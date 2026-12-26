import { decimalYear, midDay, parseDate, shortYear, sortByDate, today } from './dates';
import type { Family, FamilyEvent, Mark, ParentLink, Person, Photo, Place, Source, Story, Union } from './types';

/** Lookups over one family. Build it once per version of the family. */
export type Index = {
  family: Family;
  people: Map<string, Person>;
  places: Map<string, Place>;
  sources: Map<string, Source>;
  photos: Map<string, Photo>;
  parentsOf: Map<string, ParentLink[]>;
  childrenOf: Map<string, ParentLink[]>;
  unionsOf: Map<string, Union[]>;
  eventsOf: Map<string, FamilyEvent[]>;
  storiesOf: Map<string, Story[]>;
  marksOf: Map<string, Mark[]>;
  marksIn: Map<string, Mark[]>;
};

function group<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    if (!id) continue;
    const list = map.get(id);
    if (list) list.push(row);
    else map.set(id, [row]);
  }
  return map;
}

const indexes = new WeakMap<Family, Index>();
export function indexFamily(family: Family): Index {
  const ready = indexes.get(family);
  if (ready) return ready;
  const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((row) => [row.id, row]));
  const people = byId(family.person);
  const known = (id: string) => people.has(id);
  const links = family.parent.filter((link) => known(link.childId) && known(link.parentId));
  const unionsOf = new Map<string, Union[]>();
  for (const union of family.union) {
    for (const id of new Set([union.a, union.b])) {
      if (!known(id)) continue;
      const list = unionsOf.get(id);
      if (list) list.push(union);
      else unionsOf.set(id, [union]);
    }
  }
  const storiesOf = new Map<string, Story[]>();
  for (const story of family.story) {
    for (const id of storyPeople(story)) {
      const list = storiesOf.get(id);
      if (list) list.push(story);
      else storiesOf.set(id, [story]);
    }
  }
  const index: Index = {
    family,
    people,
    places: byId(family.place),
    sources: byId(family.source),
    photos: byId(family.photo),
    parentsOf: group(links, (link) => link.childId),
    childrenOf: group(links, (link) => link.parentId),
    unionsOf,
    eventsOf: group(family.event, (event) => event.personId),
    storiesOf,
    marksOf: group(family.mark, (mark) => mark.personId),
    marksIn: group(family.mark, (mark) => mark.photoId)
  };
  indexes.set(family, index);
  return index;
}

export function storyPeople(story: Story): string[] {
  return story.people.split(/\s+/).filter(Boolean);
}

/** The first event of a kind: the version the family leads with. */
export function eventOf(index: Index, personId: string, kind: FamilyEvent['kind']): FamilyEvent | undefined {
  return index.eventsOf.get(personId)?.find((event) => event.kind === kind);
}
export function eventsOf(index: Index, personId: string, kind: FamilyEvent['kind']): FamilyEvent[] {
  return index.eventsOf.get(personId)?.filter((event) => event.kind === kind) ?? [];
}
export function birthText(index: Index, id: string): string {
  return eventOf(index, id, 'birth')?.date ?? '';
}
export function deathText(index: Index, id: string): string {
  return eventOf(index, id, 'death')?.date ?? '';
}
export function yearFrom(text: string): number | null {
  const date = parseDate(text);
  return date ? decimalYear(midDay(date)) : null;
}

export function fullName(person: Person | undefined): string {
  if (!person) return 'Someone not named yet';
  return `${person.given} ${person.surname}`.trim() || person.nativeName || 'Name not known';
}
export function firstName(person: Person | undefined): string {
  if (!person) return 'someone';
  return person.given.split(' ')[0] || fullName(person);
}
export function lifespan(index: Index, id: string): string {
  const born = shortYear(birthText(index, id));
  const death = eventOf(index, id, 'death');
  if (death) return `${born || '?'}–${shortYear(death.date) || '?'}`;
  return born ? `born ${born}` : '';
}

export function sortedEvents(index: Index, id: string): FamilyEvent[] {
  const rank = (event: FamilyEvent) => (event.kind === 'birth' ? 0 : event.kind === 'death' ? 2 : event.kind === 'burial' ? 3 : 1);
  return [...(index.eventsOf.get(id) ?? [])].sort((a, b) => rank(a) - rank(b) || sortByDate(a.date, b.date));
}

/** Everyone below a person, through any kind of parent link. */
export function descendantsOf(index: Index, id: string): Set<string> {
  return walk(id, (current) => (index.childrenOf.get(current) ?? []).map((link) => link.childId));
}
export function ancestorsOf(index: Index, id: string): Set<string> {
  return walk(id, (current) => (index.parentsOf.get(current) ?? []).map((link) => link.parentId));
}
function walk(start: string, next: (id: string) => string[]): Set<string> {
  const seen = new Set<string>();
  const queue = [start];
  while (queue.length) {
    for (const id of next(queue.pop()!)) {
      if (id === start || seen.has(id)) continue;
      seen.add(id);
      queue.push(id);
    }
  }
  return seen;
}

export function partnerIn(union: Union, id: string): string {
  return union.a === id ? union.b : union.a;
}

/** Where someone lived in a year: the last dated place at or before it. */
export function placeInYear(index: Index, id: string, year: number): Place | undefined {
  let best: { at: number; placeId: string } | undefined;
  for (const event of index.eventsOf.get(id) ?? []) {
    if (!event.placeId || event.kind === 'burial') continue;
    const at = event.kind === 'birth' ? (yearFrom(event.date) ?? -Infinity) : yearFrom(event.date);
    if (at === null || Math.floor(at) > year) continue;
    if (!best || at > best.at) best = { at, placeId: event.placeId };
  }
  return best && index.places.get(best.placeId);
}

export function currentYear(): number {
  return decimalYear(today());
}
export function regionOf(place: Place | undefined): string {
  return place ? place.region || place.name : '';
}
