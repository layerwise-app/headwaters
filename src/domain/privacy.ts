import { parseDate, yearsBetween, today } from './dates';
import { indexFamily, storyPeople, type Index } from './family';
import type { Family, Person } from './types';

/** Someone with no death recorded counts as living until this age. */
export const LIVING_UNDER = 110;
/** Nobody is a parent, partner, or worker before this age. */
const YOUNGEST_GROWNUP = 12;

/** The latest day this person could have been born, given all we know. */
function latestBirth(index: Index, id: string): number {
  let latest = Infinity;
  const consider = (text: string, yearsBefore: number) => {
    const date = parseDate(text);
    if (date && Number.isFinite(date.latest)) latest = Math.min(latest, date.latest - Math.floor(yearsBefore * 365.25));
  };
  const births = (index.eventsOf.get(id) ?? []).filter((event) => event.kind === 'birth');
  // When sources disagree, trust the one that keeps the person protected.
  const stated = births.map((event) => parseDate(event.date)?.latest ?? Infinity);
  if (stated.length) latest = Math.max(...stated);
  if (latest !== Infinity) return latest;
  for (const event of index.eventsOf.get(id) ?? []) consider(event.date, 0);
  for (const union of index.unionsOf.get(id) ?? []) consider(union.start, YOUNGEST_GROWNUP);
  for (const link of index.childrenOf.get(id) ?? []) {
    if (link.kind !== 'birth') continue;
    for (const event of index.eventsOf.get(link.childId) ?? []) if (event.kind === 'birth') consider(event.date, YOUNGEST_GROWNUP);
  }
  return latest;
}

/** Living: no death recorded, and not certainly 110 or older. */
export function isLiving(index: Index, id: string, now = today()): boolean {
  if ((index.eventsOf.get(id) ?? []).some((event) => event.kind === 'death' || event.kind === 'burial')) return false;
  const latest = latestBirth(index, id);
  return latest === Infinity || yearsBetween(latest, now) < LIVING_UNDER;
}

export const LIVING_NAME = 'Living';

function maskPerson(id: string): Person {
  return { id, given: LIVING_NAME, surname: '', birthSurname: '', nickname: '', nativeName: '', sex: '', shown: false, notSameAs: '', note: '' };
}

/**
 * What people outside the family may see. Living people keep only their place
 * in the river. Everything that names them goes, before anything is sent.
 */
export function redactLiving(family: Family, now = today()): Family {
  const index = indexFamily(family);
  // IDs can carry a name too (the sample files use readable ones), so hidden
  // people and the rows that join them get neutral ones.
  const alias = new Map<string, string>();
  const maskId = (id: string) => alias.get(id) ?? id;
  const hidden = new Set(family.person.filter((person) => !person.shown && isLiving(index, person.id, now)).map((person) => person.id));
  [...hidden].forEach((id, n) => alias.set(id, `living-${n + 1}`));
  // Marks and stories can point at people who were never added to the river.
  const hiddenPhotos = new Set(family.mark.filter((mark) => hidden.has(mark.personId)).map((mark) => mark.photoId));
  const names = nameParts(family, hidden);
  const mentions = (...texts: string[]) => names !== null && texts.some((text) => names.test(text));

  const event = family.event
    .filter((row) => !hidden.has(row.personId))
    .map((row) => (mentions(row.note) ? { ...row, note: '' } : row));
  const story = family.story.filter((row) => !storyPeople(row).some((id) => hidden.has(id)) && !mentions(row.title, row.body, row.teller));
  const photo = family.photo.filter((row) => !hiddenPhotos.has(row.id) && !mentions(row.caption, row.alt));
  const photos = new Set(photo.map((row) => row.id));
  const mark = family.mark.filter((row) => photos.has(row.photoId));
  const union = family.union.map((row, n) =>
    hidden.has(row.a) || hidden.has(row.b)
      ? { ...row, id: `union-${n + 1}`, a: maskId(row.a), b: maskId(row.b), kind: 'unknown' as const, start: '', end: '', placeId: '', sourceId: '' }
      : row
  );
  const parent = family.parent.map((row, n) =>
    hidden.has(row.childId) || hidden.has(row.parentId)
      ? { id: `parent-${n + 1}`, childId: maskId(row.childId), parentId: maskId(row.parentId), kind: 'unknown' as const, sourceId: '' }
      : row
  );
  const usedPlaces = new Set([...event, ...union, ...photo].map((row) => row.placeId));
  const usedSources = new Set([...event, ...union, ...parent, ...story].map((row) => row.sourceId));
  return {
    ...family,
    name: mentions(family.name) ? 'A family river' : family.name,
    person: family.person.map((person) =>
      hidden.has(person.id)
        ? maskPerson(maskId(person.id))
        : { ...person, notSameAs: '', note: mentions(person.note) ? '' : person.note }
    ),
    event,
    union,
    parent,
    place: family.place.filter((row) => usedPlaces.has(row.id)).map((row) => (mentions(row.note) ? { ...row, note: '' } : row)),
    story,
    photo,
    mark,
    source: family.source
      .filter((row) => usedSources.has(row.id))
      .map((row) => (mentions(row.title, row.detail) ? { ...row, title: 'A family source', detail: '' } : row))
  };
}

/** First names that are also everyday words. These count only when capitalized. */
const EVERYDAY = new Set('mark will rose grace hope joy may june april august art bill frank faith pat sue rob dot gene drew chase hunter victor dawn ivy lily daisy iris ruby pearl amber holly jack nick grant rich guy miles carol angel christian don ray max pop sunny summer autumn melody harmony charity mercy patience prudence honor earl duke dean chance ace cliff rocky sandy penny ginger olive basil sage clay reed forest glen dale lane brook river sky star misty stormy crystal gem opal jade peg wren'.split(' '));

/** Matches the full or first name of a hidden person inside free text. */
function nameParts(family: Family, hidden: Set<string>): { test: (text: string) => boolean } | null {
  const words = new Set<string>();
  for (const person of family.person) {
    if (!hidden.has(person.id)) continue;
    for (const text of [person.given, person.nickname, person.nativeName, `${person.given} ${person.surname}`.trim()]) {
      const clean = text.trim();
      if (clean.length >= 2) words.add(clean);
    }
    const first = person.given.trim().split(/\s+/)[0] ?? '';
    if (first.length >= 2) words.add(first);
  }
  if (!words.size) return null;
  const pattern = (list: string[], flags: string) =>
    list.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, flags) : null;
  const all = [...words];
  const common = (word: string) => EVERYDAY.has(word.toLowerCase());
  const strict = pattern(all.filter((word) => !common(word)), 'iu');
  const loose = pattern(all.filter(common).flatMap((word) => [word, word.toUpperCase()]), 'u');
  return { test: (text) => Boolean(strict?.test(text) || loose?.test(text)) };
}

export function hiddenPeople(redacted: Family): Set<string> {
  return new Set(redacted.person.filter((person) => person.given === LIVING_NAME && !person.surname).map((person) => person.id));
}
