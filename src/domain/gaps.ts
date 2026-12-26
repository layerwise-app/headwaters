import { contradicts, formatDate } from './dates';
import { birthText, eventsOf, eventOf, firstName, fullName, indexFamily, type Index } from './family';
import type { Family } from './types';

/** Something the family doesn't know, worded so that it can be sent. */
export type Gap = {
  key: string;
  question: string;
  personId: string;
  photoId: string;
  weight: number;
};

const own = (name: string) => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

export function findGaps(family: Family): Gap[] {
  const index = indexFamily(family);
  const gaps: Gap[] = [];
  const add = (key: string, question: string, personId: string, weight: number, photoId = '') => gaps.push({ key, question, personId, photoId, weight });
  for (const mark of family.mark) {
    if (mark.personId) continue;
    const beside = (index.marksIn.get(mark.photoId) ?? []).filter((other) => other.personId).sort((a, b) => Math.abs(a.x - mark.x) - Math.abs(b.x - mark.x))[0];
    const photo = index.photos.get(mark.photoId);
    if (!photo) continue;
    const word = /\bwoman\b/i.test(photo.alt) && beside && index.people.get(beside.personId)?.sex === 'male' ? 'the woman' : 'the person';
    add(`mark:${mark.id}`, beside ? `Who is ${word} beside ${firstName(index.people.get(beside.personId))}?` : `Who is in this photo${photo.date ? ` from ${formatDate(photo.date)}` : ''}?`, beside?.personId ?? '', 10, photo.id);
  }
  for (const person of family.person) {
    const name = firstName(person);
    const full = fullName(person);
    const parents = (index.parentsOf.get(person.id) ?? []).filter((link) => link.kind === 'birth');
    const links = (index.parentsOf.get(person.id)?.length ?? 0) + (index.childrenOf.get(person.id)?.length ?? 0) + (index.unionsOf.get(person.id)?.length ?? 0);
    const births = eventsOf(index, person.id, 'birth');
    if (births.length > 1 && contradicts(births[0]!.date, births[1]!.date)) {
      add(`disagree:${person.id}`, `Was ${full} born ${on(births[0]!.date)} or ${on(births[1]!.date)}?`, person.id, 8);
    }
    if (!links) add(`loose:${person.id}`, `How is ${full} related to the family?`, person.id, 9);
    if (parents.length === 1 && !(index.parentsOf.get(person.id) ?? []).some((link) => link.kind === 'unknown')) {
      const known = index.people.get(parents[0]!.parentId);
      const role = known?.sex === 'female' ? 'father' : known?.sex === 'male' ? 'mother' : 'other parent';
      add(`parent:${person.id}`, `Who was ${own(full)} ${role}?`, person.id, 7);
    }
    if (parents.length === 0 && links && !(index.parentsOf.get(person.id)?.length) && (index.childrenOf.get(person.id)?.length ?? 0) > 0) {
      add(`parents:${person.id}`, `Who were ${own(full)} parents, and where did they live?`, person.id, 3);
    }
    if (!birthText(index, person.id)) add(`birth:${person.id}`, `When and where was ${full} born?`, person.id, 5);
    else if (!births[0]!.placeId) add(`place:${person.id}`, `Where was ${full} born?`, person.id, 4);
    const died = eventOf(index, person.id, 'death');
    if (died && !died.date) add(`death:${person.id}`, `When did ${full} die?`, person.id, 4);
    if (!index.storiesOf.has(person.id) && links) add(`story:${person.id}`, `What is one thing ${name} did that nobody else would have done?`, person.id, 2);
  }
  return gaps.sort((a, b) => b.weight - a.weight || (a.key < b.key ? -1 : 1));
}
function on(date: string): string {
  const text = formatDate(date);
  return /^(about|before|after|between)/.test(text) ? text : /\d+, \d{4}$/.test(text) ? `on ${text}` : `in ${text}`;
}

/** How well a person's part of the river is known, from 0 to 1. */
export function knownShare(index: Index, id: string): number {
  let share = 0;
  if (birthText(index, id)) share += 0.35;
  if ((index.eventsOf.get(id) ?? []).some((event) => event.placeId)) share += 0.25;
  if ((index.parentsOf.get(id) ?? []).length) share += 0.2;
  if (index.storiesOf.has(id) || index.marksOf.has(id)) share += 0.2;
  return share;
}
