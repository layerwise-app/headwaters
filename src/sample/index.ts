// Reads the plain files in this folder into a family. The README explains
// how to edit them. Anything misspelled stops the build with a clear message.

import { formatDate } from '~/domain/dates';
import { emptyFamily, type EventKind, type Family, type ParentKind, type Sex, type UnionKind } from '~/domain/types';
import people from './people.json';
import unions from './unions.json';
import places from './places.json';
import sources from './sources.json';
import photos from './photos.json';

type PersonFile = {
  id: string;
  given: string;
  surname: string;
  sex?: string;
  native?: string;
  birthSurname?: string;
  nickname?: string;
  born?: string | string[];
  died?: string | string[];
  parents?: string[];
  adoptedBy?: string[];
  stepParents?: string[];
  events?: string[];
  shown?: boolean;
  note?: string;
};
type PhotoFile = {
  id: string;
  file: string;
  width: number;
  height: number;
  date: string;
  place: string;
  caption: string;
  alt: string;
  people: Record<string, [number, number]>;
};

const storyFiles = import.meta.glob<string>('./stories/*.md', { query: '?raw', import: 'default', eager: true });

/** "April 3, 1908 @ Tiszahalom, Hungary # parish-register -- A note" */
export function readLine(line: string) {
  const [main = '', note = ''] = split(line, ' -- ');
  const [where = '', source = ''] = split(main, ' # ');
  const at = where.indexOf('@');
  return {
    date: formatDate(at < 0 ? where : where.slice(0, at)),
    place: at < 0 ? '' : where.slice(at + 1).trim(),
    source: source.trim(),
    note: note.trim()
  };
}
function split(text: string, mark: string): string[] {
  const at = text.indexOf(mark);
  return at < 0 ? [text] : [text.slice(0, at), text.slice(at + mark.length)];
}

export function readStory(file: string, text: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
  if (!match) throw new Error(`${file}: start the story with a block between 2 lines of ---`);
  const head = Object.fromEntries(
    match[1]!.split(/\r?\n/).filter(Boolean).map((line) => {
      const at = line.indexOf(':');
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
    })
  );
  return { title: head.title ?? '', teller: head.teller ?? '', date: formatDate(head.date ?? ''), people: head.people ?? '', body: match[2]!.trim() };
}

function build(): Family {
  const family = emptyFamily('sample', 'The Varga-Bell river');
  const ids = new Set((people as PersonFile[]).map((person) => person.id));
  if (ids.size !== people.length) throw new Error('people.json: 2 people have the same id');
  const knownSources = new Set(sources.map((source) => source.id));
  const check = (id: string, where: string) => {
    if (!ids.has(id)) throw new Error(`${where}: there is no person with the id "${id}" in people.json`);
    return id;
  };
  const checkSource = (id: string, where: string) => {
    if (id && !knownSources.has(id)) throw new Error(`${where}: there is no source with the id "${id}" in sources.json`);
    return id;
  };
  const placeIds = new Map<string, string>();
  const place = (name: string) => {
    if (!name) return '';
    const known = placeIds.get(name);
    if (known) return known;
    const id = `place-${placeIds.size + 1}`;
    placeIds.set(name, id);
    const details = (places as { name: string; region?: string; note?: string }[]).find((item) => item.name === name);
    family.place.push({ id, name, region: details?.region ?? '', note: details?.note ?? '' });
    return id;
  };
  for (const item of places) place(item.name);
  family.source = sources.map((source) => ({ ...source }));

  for (const person of people as PersonFile[]) {
    family.person.push({
      id: person.id,
      given: person.given,
      surname: person.surname,
      birthSurname: person.birthSurname ?? '',
      nickname: person.nickname ?? '',
      nativeName: person.native ?? '',
      sex: (person.sex ?? '') as Sex,
      shown: person.shown ?? false,
      notSameAs: '',
      note: person.note ?? ''
    });
    const event = (kind: EventKind, line: string, n: number) => {
      const read = readLine(line);
      family.event.push({ id: `${person.id}-${kind}-${n}`, personId: person.id, kind, date: read.date, placeId: place(read.place), note: read.note, sourceId: checkSource(read.source, person.id) });
    };
    [person.born ?? []].flat().forEach((line, n) => event('birth', line, n));
    (person.events ?? []).forEach((line, n) => {
      const at = line.indexOf(':');
      event(line.slice(0, at).trim() as EventKind, line.slice(at + 1), n);
    });
    [person.died ?? []].flat().forEach((line, n) => event('death', line, n));
    const link = (kind: ParentKind, list: string[] | undefined) =>
      (list ?? []).forEach((parentId) => family.parent.push({ id: `${person.id}-of-${parentId}`, childId: person.id, parentId: check(parentId, person.id), kind, sourceId: '' }));
    link('birth', person.parents);
    link('adoptive', person.adoptedBy);
    link('step', person.stepParents);
  }
  (unions as { partners: string[]; kind: string; start: string; end?: string }[]).forEach((union) => {
    const start = readLine(union.start);
    const [a = '', b = ''] = union.partners;
    family.union.push({ id: `${a}-and-${b}`, a: check(a, 'unions.json'), b: check(b, 'unions.json'), kind: union.kind as UnionKind, start: start.date, end: union.end ?? '', placeId: place(start.place), sourceId: checkSource(start.source, 'unions.json') });
  });
  for (const [file, text] of Object.entries(storyFiles).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const id = file.replace(/^.*\//, '').replace(/\.md$/, '');
    const story = readStory(file, text);
    story.people.split(/\s+/).filter(Boolean).forEach((person) => check(person, file));
    family.story.push({ id, title: story.title, body: story.body, teller: story.teller, date: story.date, people: story.people, sourceId: '' });
  }
  for (const photo of photos as unknown as PhotoFile[]) {
    family.photo.push({ id: photo.id, file: photo.file, width: photo.width, height: photo.height, date: formatDate(photo.date), placeId: place(photo.place), caption: photo.caption, alt: photo.alt });
    Object.entries(photo.people).forEach(([person, [x, y]], n) =>
      family.mark.push({ id: `${photo.id}-${n}`, photoId: photo.id, personId: person.startsWith('?') ? '' : check(person, 'photos.json'), x, y })
    );
  }
  return family;
}

export const sampleFamily: Family = build();
