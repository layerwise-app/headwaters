// Names the way between 2 people: "Ilona is your grandmother's half-sister."
// The search walks parents, children, and partners, then turns each stretch of
// blood or law into the words a family would use.

import { firstName, fullName, partnerIn, type Index } from './family';
import type { ParentKind, Sex, Union } from './types';

type Step =
  | { go: 'up' | 'down'; to: string; kind: ParentKind }
  | { go: 'partner'; to: string; union: Union | null };

export type Relation = {
  /** "half-sister", "grandmother's half-sister", "" when it's the same person. */
  term: string;
  /** Everyone along the way, from the first person to the second. */
  path: string[];
  steps: Step[];
  /** The way in short sentences. */
  trail: string[];
  /** The nearest shared ancestors, when there are any. */
  shared: string[];
};

const COST = { up: 1, down: 1, partner: 1.45 };
const KIND_COST: Record<ParentKind, number> = { birth: 0, adoptive: 0.01, unknown: 0.02, foster: 0.3, step: 0.4 };

/** The easiest way to say how 2 people are connected. */
function findWay(index: Index, from: string, to: string): Step[] | null {
  // State: person plus whether this stretch has started going down.
  type State = { cost: number; id: string; down: boolean; prev: State | null; step: Step | null };
  const best = new Map<string, number>();
  const buckets: State[] = [{ cost: 0, id: from, down: false, prev: null, step: null }];
  const key = (id: string, down: boolean) => (down ? `${id}>` : id);
  best.set(key(from, false), 0);
  const push = (state: State) => {
    const name = key(state.id, state.down);
    const known = best.get(name);
    if (known !== undefined && known <= state.cost + 1e-9) return;
    best.set(name, state.cost);
    let low = 0;
    let high = buckets.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (buckets[mid]!.cost > state.cost) low = mid + 1;
      else high = mid;
    }
    buckets.splice(low, 0, state);
  };
  while (buckets.length) {
    const state = buckets.pop()!;
    if (state.cost > best.get(key(state.id, state.down))! + 1e-9) continue;
    if (state.id === to) {
      const steps: Step[] = [];
      for (let at: State | null = state; at?.step; at = at.prev) steps.push(at.step);
      return steps.reverse();
    }
    const move = (step: Step, down: boolean, cost: number) => push({ cost: state.cost + cost, id: step.to, down, prev: state, step });
    if (!state.down) {
      for (const link of index.parentsOf.get(state.id) ?? []) {
        move({ go: 'up', to: link.parentId, kind: link.kind }, false, COST.up + KIND_COST[link.kind]);
      }
    }
    for (const link of index.childrenOf.get(state.id) ?? []) {
      move({ go: 'down', to: link.childId, kind: link.kind }, true, COST.down + KIND_COST[link.kind]);
    }
    const partners = new Set<string>();
    for (const union of index.unionsOf.get(state.id) ?? []) {
      const other = partnerIn(union, state.id);
      if (!other || !index.people.has(other)) continue;
      partners.add(other);
      move({ go: 'partner', to: other, union }, false, COST.partner + (union.end ? 0.2 : 0));
    }
    // Two people with a child together, but no union written down.
    for (const link of index.childrenOf.get(state.id) ?? []) {
      if (link.kind !== 'birth') continue;
      for (const other of index.parentsOf.get(link.childId) ?? []) {
        if (other.kind !== 'birth' || other.parentId === state.id || partners.has(other.parentId)) continue;
        partners.add(other.parentId);
        move({ go: 'partner', to: other.parentId, union: null }, false, COST.partner + 0.1);
      }
    }
  }
  return null;
}

const pick = (sex: Sex | undefined, female: string, male: string, either: string) => (sex === 'female' ? female : sex === 'male' ? male : either);

function greats(count: number): string {
  return count <= 0 ? '' : count <= 2 ? 'great-'.repeat(count) : `${count}${ending(count)} great-`;
}
function ending(count: number): string {
  if (count % 100 >= 11 && count % 100 <= 13) return 'th';
  return ['th', 'st', 'nd', 'rd'][count % 10] ?? 'th';
}

/** The kinds that change a word: "adoptive", "foster", "step". */
function shade(kinds: ParentKind[]): '' | 'adoptive' | 'foster' | 'step' {
  if (kinds.includes('step')) return 'step';
  if (kinds.includes('foster')) return 'foster';
  return kinds.includes('adoptive') ? 'adoptive' : '';
}
function shaded(term: string, kind: ReturnType<typeof shade>): string {
  if (!kind) return term;
  return kind === 'step' ? `step${/^(great|\d)/.test(term) ? '-' : ''}${term}` : `${kind} ${term}`;
}

function birthParents(index: Index, id: string): string[] {
  return (index.parentsOf.get(id) ?? []).filter((link) => link.kind === 'birth').map((link) => link.parentId);
}

/** Half when 1 parent is shared and another is known to differ. */
function isHalf(index: Index, a: string, b: string): boolean {
  const first = birthParents(index, a);
  const second = birthParents(index, b);
  const shared = first.filter((id) => second.includes(id)).length;
  return shared === 1 && (first.length > 1 || second.length > 1);
}

type Leg = { ids: string[]; steps: Extract<Step, { go: 'up' | 'down' }>[] };

/** Words for a stretch that goes up, then down. Null when it needs 2 words. */
function bloodTerm(index: Index, leg: Leg): string[] {
  const ups = leg.steps.filter((step) => step.go === 'up').length;
  const downs = leg.steps.length - ups;
  const sex = index.people.get(leg.ids[leg.ids.length - 1]!)?.sex;
  const kind = shade(leg.steps.map((step) => step.kind));
  if (!downs) {
    const base = ups === 1 ? pick(sex, 'mother', 'father', 'parent') : `${greats(ups - 2)}grand${pick(sex, 'mother', 'father', 'parent')}`;
    return [shaded(base, kind)];
  }
  if (!ups) {
    const base = downs === 1 ? pick(sex, 'daughter', 'son', 'child') : `${greats(downs - 2)}grand${pick(sex, 'daughter', 'son', 'child')}`;
    return [shaded(base, kind)];
  }
  const left = leg.ids[ups - 1]!;
  const right = leg.ids[ups + 1]!;
  const full = kind === '' || kind === 'adoptive';
  const half = kind === '' && isHalf(index, left, right);
  if (ups === 1 && downs === 1) {
    const base = pick(sex, 'sister', 'brother', 'sibling');
    return [half ? `half-${base}` : shaded(base, kind)];
  }
  if (downs === 1) {
    // "grandmother's half-sister" is clearer than any single word for it.
    if (half || !full) {
      const up: Leg = { ids: leg.ids.slice(0, ups), steps: leg.steps.slice(0, ups - 1) };
      const across: Leg = { ids: leg.ids.slice(ups - 1), steps: leg.steps.slice(ups - 1) };
      return [...bloodTerm(index, up), ...bloodTerm(index, across)];
    }
    return [shaded(`${greats(ups - 2)}${pick(sex, 'aunt', 'uncle', 'aunt or uncle')}`, kind)];
  }
  if (ups === 1) {
    const base = `${greats(downs - 2)}${pick(sex, 'niece', 'nephew', 'niece or nephew')}`;
    if (half || !full) {
      const across: Leg = { ids: leg.ids.slice(0, 3), steps: leg.steps.slice(0, 2) };
      const down: Leg = { ids: leg.ids.slice(2), steps: leg.steps.slice(2) };
      return [...bloodTerm(index, across), ...bloodTerm(index, down)];
    }
    return [shaded(base, kind)];
  }
  const degree = Math.min(ups, downs) - 1;
  const removed = Math.abs(ups - downs);
  const times = removed === 0 ? '' : removed === 1 ? ' once removed' : ` ${removed} times removed`;
  return [shaded(`${half ? 'half-' : ''}${degree}${ending(degree)} cousin${times}`, kind === 'step' ? 'step' : kind).replace(/^step(\d)/, 'step-$1')];
}

function partnerTerm(index: Index, id: string, union: Union | null): string {
  const sex = index.people.get(id)?.sex;
  if (!union) return 'co-parent';
  const ended = union.end.trim() !== '';
  const word = union.kind === 'married' ? pick(sex, 'wife', 'husband', 'spouse') : 'partner';
  return ended ? `former ${word}` : word;
}

type Piece = { kind: 'blood'; leg: Leg } | { kind: 'partner'; id: string; union: Union | null };

function words(index: Index, from: string, steps: Step[]): string[] {
  const pieces: Piece[] = [];
  let at = from;
  for (const step of steps) {
    if (step.go === 'partner') pieces.push({ kind: 'partner', id: step.to, union: step.union });
    else {
      const last = pieces[pieces.length - 1];
      if (last?.kind === 'blood') {
        last.leg.ids.push(step.to);
        last.leg.steps.push(step);
      } else pieces.push({ kind: 'blood', leg: { ids: [at, step.to], steps: [step] } });
    }
    at = step.to;
  }
  const shape = (piece: Piece | undefined) => {
    if (piece?.kind !== 'blood') return '';
    const ups = piece.leg.steps.filter((step) => step.go === 'up').length;
    return `${ups}/${piece.leg.steps.length - ups}`;
  };
  const lawful = (piece: Piece | undefined): boolean => piece?.kind === 'partner' && piece.union?.kind === 'married' && !piece.union.end;
  const plain = (piece: Piece | undefined): boolean => piece?.kind === 'blood' && piece.leg.steps.every((step) => step.kind === 'birth' || step.kind === 'unknown');
  const out: string[] = [];
  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i]!;
    const next = pieces[i + 1];
    const after = pieces[i + 2];
    const sexOf = (item: Piece) => index.people.get(item.kind === 'partner' ? item.id : item.leg.ids[item.leg.ids.length - 1]!)?.sex;
    if (piece.kind === 'blood' && next?.kind === 'partner') {
      const s = shape(piece);
      // A parent's partner is a stepparent; their child is a stepsibling.
      if (/^\d+\/0$/.test(s) && plain(piece) && next.union) {
        const ups = piece.leg.steps.length;
        if (after && shape(after) === '0/1' && plain(after) && ups === 1) {
          out.push(`step${pick(sexOf(after), 'sister', 'brother', 'sibling')}`);
          i += 2;
          continue;
        }
        const base = ups === 1 ? pick(sexOf(next), 'mother', 'father', 'parent') : `${greats(ups - 2)}grand${pick(sexOf(next), 'mother', 'father', 'parent')}`;
        out.push(shaded(base, 'step'));
        i += 1;
        continue;
      }
      if (lawful(next) && plain(piece)) {
        const half = s === '1/1' && isHalf(index, piece.leg.ids[0]!, piece.leg.ids[2]!);
        const base =
          s === '0/1' ? pick(sexOf(next), 'daughter-in-law', 'son-in-law', 'child-in-law')
          : s === '1/1' && !half ? pick(sexOf(next), 'sister-in-law', 'brother-in-law', 'sibling-in-law')
          : /^[2-9]\/1$/.test(s) && bloodTerm(index, piece.leg).length === 1
            ? `${greats(piece.leg.steps.length - 3)}${pick(sexOf(next), 'aunt', 'uncle', 'aunt or uncle')} by marriage`
          : '';
        if (base) {
          out.push(base);
          i += 1;
          continue;
        }
      }
    }
    if (piece.kind === 'partner' && next?.kind === 'blood') {
      const s = shape(next);
      if (s === '0/1' && plain(next) && piece.union) {
        out.push(`step${pick(sexOf(next), 'daughter', 'son', 'child')}`);
        i += 1;
        continue;
      }
      if (lawful(piece) && plain(next)) {
        const half = s === '1/1' && isHalf(index, next.leg.ids[0]!, next.leg.ids[2]!);
        const base =
          s === '1/0' ? pick(sexOf(next), 'mother-in-law', 'father-in-law', 'parent-in-law')
          : s === '1/1' && !half ? pick(sexOf(next), 'sister-in-law', 'brother-in-law', 'sibling-in-law')
          : '';
        if (base && !(s === '1/1' && after?.kind === 'partner')) {
          out.push(base);
          i += 1;
          continue;
        }
      }
    }
    if (piece.kind === 'partner') out.push(partnerTerm(index, piece.id, piece.union));
    else out.push(...bloodTerm(index, piece.leg));
  }
  return out;
}

function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`;
}
function chain(terms: string[]): string {
  return terms.map((term, i) => (i < terms.length - 1 ? possessive(term) : term)).join(' ');
}

function stepWord(index: Index, step: Step): string {
  const person = index.people.get(step.to);
  if (step.go === 'partner') return partnerTerm(index, step.to, step.union);
  const base = step.go === 'up' ? pick(person?.sex, 'mother', 'father', 'parent') : pick(person?.sex, 'daughter', 'son', 'child');
  return shaded(base, shade([step.kind]));
}

/** How `to` is related to `from`, or null when no way is known. */
export function relate(index: Index, from: string, to: string): Relation | null {
  if (from === to) return { term: '', path: [from], steps: [], trail: [], shared: [] };
  const steps = findWay(index, from, to);
  if (!steps) return null;
  const path = [from, ...steps.map((step) => step.to)];
  const trail = steps.map((step, i) => `${possessive(firstName(index.people.get(path[i]!)))} ${stepWord(index, step)} is ${fullName(index.people.get(step.to))}`);
  const shared: string[] = [];
  steps.forEach((step, i) => {
    const next = steps[i + 1];
    if (step.go === 'up' && next?.go === 'down') {
      shared.push(step.to);
      const other = birthParents(index, path[i]!).find((id) => id !== step.to && birthParents(index, next.to).includes(id));
      if (other) shared.push(other);
    }
  });
  return { term: chain(words(index, from, steps)), path, steps, trail, shared };
}

/** "Ilona is your grandmother's half-sister." `me` is said as "you". */
export function relationSentence(index: Index, from: string, to: string, me?: string): string {
  const a = index.people.get(from);
  const b = index.people.get(to);
  const relation = relate(index, from, to);
  const nameA = firstName(a) === firstName(b) ? fullName(a) : firstName(a);
  const nameB = firstName(a) === firstName(b) ? fullName(b) : firstName(b);
  if (!relation) {
    return me === from
      ? `Nobody has found a way from you to ${nameB} yet.`
      : `Nobody has found a way from ${nameA} to ${nameB} yet.`;
  }
  if (!relation.term) return me === from ? 'That is you.' : 'That is the same person.';
  if (me === to) return `You are ${possessive(nameA)} ${relation.term}.`;
  return `${nameB} is ${me === from ? 'your' : possessive(nameA)} ${relation.term}.`;
}
