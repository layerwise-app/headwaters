import { editOp, removeOp } from './changes';
import { compareDates, contradicts, parseDate } from './dates';
import { ancestorsOf, birthText, deathText, fullName, indexFamily, partnerIn, type Index } from './family';
import type { Family, Op, Person } from './types';

const plain = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Close spellings of the same name in the countries families come from. */
const SAME_NAMES = [
  ['jozef', 'jozsef', 'joseph', 'joe', 'jozsi', 'josef', 'jose'],
  ['istvan', 'stephen', 'steven', 'steve', 'stefan'],
  ['mihaly', 'michael', 'mike', 'michal', 'miguel'],
  ['janos', 'john', 'jan', 'johann', 'juan', 'ivan', 'jack'],
  ['erzsebet', 'elizabeth', 'elisabeth', 'betty', 'liz', 'bessie'],
  ['margit', 'margaret', 'peg', 'peggy', 'maggie', 'margarita'],
  ['maria', 'mary', 'marie', 'mariya'],
  ['gyorgy', 'george', 'jorge', 'georg'],
  ['katalin', 'katherine', 'catherine', 'kate', 'kathy', 'katarina'],
  ['anna', 'ann', 'anne', 'annie'],
  ['ilona', 'helen', 'helena', 'elena'],
  ['ferenc', 'frank', 'francis', 'franz', 'francisco'],
  ['karoly', 'charles', 'carl', 'karl', 'carlos', 'charlie'],
  ['william', 'bill', 'will', 'wilhelm', 'vilmos'],
  ['robert', 'bob', 'rob'],
  ['dorothy', 'dot', 'dora', 'dorottya']
];
const nameGroup = new Map(SAME_NAMES.flatMap((names, group) => names.map((name) => [name, group] as const)));

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}
function likeFirst(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const group = nameGroup.get(a);
  if (group !== undefined && group === nameGroup.get(b)) return 0.85;
  return a.length > 3 && distance(a, b) === 1 ? 0.7 : 0;
}

export type Duplicate = { a: string; b: string; score: number; why: string[] };

export function findDuplicates(family: Family, limit = 40): Duplicate[] {
  const index = indexFamily(family);
  const surnames = (person: Person) => [plain(person.surname), plain(person.birthSurname)].filter(Boolean);
  const buckets = new Map<string, Person[]>();
  for (const person of family.person) {
    for (const name of new Set(surnames(person).map((text) => text.slice(0, 3)))) {
      const list = buckets.get(name);
      if (list) list.push(person);
      else buckets.set(name, [person]);
    }
  }
  const seen = new Set<string>();
  const found: Duplicate[] = [];
  for (const people of buckets.values()) {
    for (let i = 0; i < people.length; i += 1) {
      for (let j = i + 1; j < people.length; j += 1) {
        const a = people[i]!;
        const b = people[j]!;
        const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const match = compare(index, a, b);
        if (match) found.push(match);
      }
    }
  }
  return found.sort((x, y) => y.score - x.score).slice(0, limit);

  function compare(index: Index, a: Person, b: Person): Duplicate | null {
    if (a.notSameAs.split(' ').includes(b.id) || b.notSameAs.split(' ').includes(a.id)) return null;
    if (a.sex && b.sex && a.sex !== b.sex) return null;
    const first = (person: Person) => plain(person.given).split(' ')[0] ?? '';
    const given = Math.max(likeFirst(first(a), first(b)), a.nickname ? likeFirst(plain(a.nickname), first(b)) * 0.9 : 0, b.nickname ? likeFirst(first(a), plain(b.nickname)) * 0.9 : 0);
    if (!given) return null;
    const last = surnames(a).some((name) => surnames(b).some((other) => name === other || (name.length > 4 && distance(name, other) === 1)));
    if (!last) return null;
    const born = [birthText(index, a.id), birthText(index, b.id)] as const;
    const died = [deathText(index, a.id), deathText(index, b.id)] as const;
    const far = (x: string, y: string, years: number) => {
      const p = parseDate(x);
      const q = parseDate(y);
      return Boolean(p && q && (p.earliest - q.latest > years * 365 || q.earliest - p.latest > years * 365));
    };
    if (far(born[0], born[1], 3) || far(died[0], died[1], 3)) return null;
    // Parent and child often share a name; they aren't one person.
    if (ancestorsOf(index, a.id).has(b.id) || ancestorsOf(index, b.id).has(a.id)) return null;
    if ((index.unionsOf.get(a.id) ?? []).some((union) => partnerIn(union, a.id) === b.id)) return null;
    const why = [given === 1 ? 'Same first name' : 'First names that go together', 'Same last name'];
    let score = given * 0.45 + 0.2;
    if (born[0] && born[1]) {
      if (contradicts(born[0], born[1])) why.push('Born within 3 years');
      else {
        score += 0.25;
        why.push('Birth dates agree');
      }
    }
    if (died[0] && died[1] && !contradicts(died[0], died[1])) {
      score += 0.15;
      why.push('Death dates agree');
    }
    const kin = (id: string) => new Set([...(index.parentsOf.get(id) ?? []).map((link) => link.parentId), ...(index.childrenOf.get(id) ?? []).map((link) => link.childId), ...(index.unionsOf.get(id) ?? []).map((union) => partnerIn(union, id))].filter(Boolean));
    const other = kin(b.id);
    const names = new Set([...other].map((id) => plain(fullName(index.people.get(id)))));
    const shared = [...kin(a.id)].filter((id) => other.has(id) || names.has(plain(fullName(index.people.get(id)))));
    if (shared.length) {
      const sibling = (index.parentsOf.get(a.id) ?? []).some((link) => other.has(link.parentId));
      if (sibling && born[0] && born[1] && compareDates(born[0], born[1]) !== 'same' && contradicts(born[0], born[1])) return null;
      score += 0.2;
      why.push(`Both connected to ${fullName(index.people.get(shared[0]!))}`);
    }
    return score >= 0.6 ? { a: a.id, b: b.id, score, why } : null;
  }
}

/** Joins 2 people. Nothing is lost: what differs is kept beside the original. */
export function joinOps(family: Family, keepId: string, dropId: string): Op[] {
  const index = indexFamily(family);
  const keep = index.people.get(keepId);
  const drop = index.people.get(dropId);
  if (!keep || !drop || keepId === dropId) return [];
  const ops: Op[] = [];
  const fill: Partial<Person> = {};
  const leftovers: string[] = [];
  const label: Partial<Record<keyof Person, string>> = { given: 'First name', surname: 'Last name', birthSurname: 'Birth name', nickname: 'Called', nativeName: 'Own name' };
  for (const field of ['given', 'surname', 'birthSurname', 'nickname', 'nativeName', 'sex'] as const) {
    if (!drop[field] || drop[field] === keep[field]) continue;
    if (!keep[field]) (fill as Record<string, string>)[field] = drop[field];
    else if (label[field]) leftovers.push(`${label[field]} also written ${drop[field]}.`);
  }
  const note = [keep.note, drop.note === keep.note ? '' : drop.note, leftovers.join(' ')].filter(Boolean).join('\n\n');
  if (note !== keep.note) fill.note = note;
  for (const event of index.eventsOf.get(dropId) ?? []) {
    // The same day said twice is 1 event. Details only 1 of them has are filled in.
    const twin = (index.eventsOf.get(keepId) ?? []).find((other) => other.kind === event.kind && other.date === event.date && (['placeId', 'note', 'sourceId'] as const).every((field) => !other[field] || !event[field] || other[field] === event[field]));
    if (!twin) {
      ops.push(editOp('event', event, { personId: keepId })!);
      continue;
    }
    const filled = editOp('event', twin, { placeId: twin.placeId || event.placeId, note: twin.note || event.note, sourceId: twin.sourceId || event.sourceId });
    if (filled) ops.push(filled);
    ops.push(removeOp('event', event));
  }
  for (const link of family.parent) {
    if (link.childId !== dropId && link.parentId !== dropId) continue;
    const next = { childId: link.childId === dropId ? keepId : link.childId, parentId: link.parentId === dropId ? keepId : link.parentId };
    const twin = family.parent.some((other) => other.id !== link.id && other.childId === next.childId && other.parentId === next.parentId && other.kind === link.kind);
    ops.push(twin || next.childId === next.parentId ? removeOp('parent', link) : editOp('parent', link, next)!);
  }
  for (const union of family.union) {
    if (union.a !== dropId && union.b !== dropId) continue;
    const a = union.a === dropId ? keepId : union.a;
    const b = union.b === dropId ? keepId : union.b;
    const twin = family.union.find((other) => other.id !== union.id && ((other.a === a && other.b === b) || (other.a === b && other.b === a)));
    if (twin && (!union.start || !twin.start || union.start === twin.start)) {
      const filled = editOp('union', twin, { start: twin.start || union.start, end: twin.end || union.end, placeId: twin.placeId || union.placeId, sourceId: twin.sourceId || union.sourceId });
      if (filled) ops.push(filled);
      ops.push(removeOp('union', union));
    } else ops.push(editOp('union', union, { a, b })!);
  }
  for (const mark of index.marksOf.get(dropId) ?? []) ops.push(editOp('mark', mark, { personId: keepId })!);
  for (const story of index.storiesOf.get(dropId) ?? []) {
    ops.push(editOp('story', story, { people: [...new Set(story.people.split(/\s+/).map((id) => (id === dropId ? keepId : id)))].join(' ') })!);
  }
  const edit = editOp('person', keep, fill);
  if (edit) ops.push(edit);
  ops.push(removeOp('person', drop));
  return ops;
}

export function notSameOps(a: Person, b: Person): Op[] {
  const op = editOp('person', a, { notSameAs: `${a.notSameAs} ${b.id}`.trim() });
  return op ? [op] : [];
}

