// GEDCOM 5.5.1 and 7.0, in and out. Standard tags come first so that other
// programs can read the file. What they have no tag for goes into tags that
// start with an underscore, so a round trip loses nothing.

import { formatDate, parseDate, yearOf } from './dates';
import { cleanText } from './clean';
import { fullName, indexFamily } from './family';
import { blank, emptyFamily, type EventKind, type Family, type FamilyEvent, type ParentKind, type Person } from './types';

export type GedcomVersion = '5.5.1' | '7.0';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function plainSpan(text: string): string | null {
  let m: RegExpExecArray | null;
  if (/^\d{3,4}$/.test(text)) return text;
  if ((m = /^([A-Z][a-z]+) (\d{1,2}), (\d{3,4})$/.exec(text)) && NAMES.includes(m[1]!)) return `${m[2]} ${MONTHS[NAMES.indexOf(m[1]!)]} ${m[3]}`;
  if ((m = /^([A-Z][a-z]+) (\d{3,4})$/.exec(text)) && NAMES.includes(m[1]!)) return `${MONTHS[NAMES.indexOf(m[1]!)]} ${m[2]}`;
  return null;
}
/** The date in GEDCOM words, and the original wording when it needs one. */
function dateOut(raw: string, version: GedcomVersion): { value: string; phrase: string } {
  const text = formatDate(raw);
  const date = parseDate(raw);
  if (date) {
    const m = /^(about|before|after) (.+)$/.exec(text);
    const range = /^between (.+) and (.+)$/.exec(text);
    const simple = range ? [plainSpan(range[1]!), plainSpan(range[2]!)] : [plainSpan(m ? m[2]! : text)];
    if (simple.every(Boolean)) {
      if (range) return { value: `BET ${simple[0]} AND ${simple[1]}`, phrase: '' };
      const word = m ? { about: 'ABT ', before: 'BEF ', after: 'AFT ' }[m[1]!] : '';
      return { value: `${word}${simple[0]}`, phrase: '' };
    }
  }
  if (version === '7.0') {
    const span = date && Number.isFinite(date.earliest + date.latest) ? `BET ${yearOf(date.earliest)} AND ${yearOf(date.latest)}` : '';
    return { value: span, phrase: text };
  }
  return { value: `(${text.replace(/[()]/g, '')})`, phrase: '' };
}

class Writer {
  lines: string[] = [];
  constructor(private version: GedcomVersion) {}
  add(level: number, tag: string, value = '', id = '') {
    const head = `${level}${id ? ` ${id}` : ''} ${tag}`;
    const text = value.replace(/\r\n?/g, '\n');
    const rows = text.split('\n');
    rows.forEach((row, i) => {
      let rest = /^@(?![A-Z0-9_]+@$)/i.test(row) ? `@${row}` : row;
      if (this.version === '7.0') {
        this.lines.push(i === 0 ? `${head}${rest ? ` ${rest}` : ''}` : `${level + 1} CONT${rest ? ` ${rest}` : ''}`);
        return;
      }
      // 5.5.1 allows 255 characters a line. Break inside a word, never at a space.
      let first = true;
      do {
        let cut = Math.min(rest.length, 200);
        while (cut < rest.length && cut > 1 && (rest[cut - 1] === ' ' || rest[cut] === ' ')) cut -= 1;
        const piece = rest.slice(0, cut);
        this.lines.push(first ? (i === 0 ? `${head}${piece ? ` ${piece}` : ''}` : `${level + 1} CONT${piece ? ` ${piece}` : ''}`) : `${level + 1} CONC ${piece}`);
        rest = rest.slice(cut);
        first = false;
      } while (rest);
    });
  }
}

const EVENT_TAGS: Record<EventKind, string> = { birth: 'BIRT', death: 'DEAT', residence: 'RESI', immigration: 'IMMI', occupation: 'OCCU', education: 'EDUC', baptism: 'BAPM', burial: 'BURI', military: 'EVEN', other: 'EVEN' };
const PEDI: Record<ParentKind, string> = { birth: 'birth', adoptive: 'adopted', foster: 'foster', step: 'step', unknown: 'unknown' };

export function exportGedcom(family: Family, version: GedcomVersion): string {
  const index = indexFamily(family);
  const w = new Writer(version);
  const seven = version === '7.0';
  const numbered = (rows: { id: string }[], letter: string) => new Map(rows.map((row, i) => [row.id, `@${letter}${i + 1}@`]));
  const people = numbered(family.person, 'I');
  const sources = numbered(family.source, 'S');
  const places = numbered(family.place, 'P');
  const stories = numbered(family.story, 'N');
  const photos = numbered(family.photo, 'O');

  w.add(0, 'HEAD');
  if (seven) {
    w.add(1, 'GEDC');
    w.add(2, 'VERS', '7.0');
    w.add(1, 'SCHMA');
    for (const tag of ['_PLACE', '_REGN', '_SHOW', '_NOTSAME', '_TITLE', '_TELLER', '_KIND', '_DATE', '_POS', '_MARK', '_ALT', '_SIZE', '_PARENTS', '_ENDED', '_FAMILY']) {
      w.add(2, 'TAG', `${tag} https://layerwise.app/headwaters/gedcom#${tag.slice(1).toLowerCase()}`);
    }
  }
  w.add(1, 'SOUR', 'HEADWATERS');
  w.add(2, 'NAME', 'Headwaters');
  if (!seven) {
    w.add(1, 'SUBM', '@U1@');
    w.add(1, 'GEDC');
    w.add(2, 'VERS', '5.5.1');
    w.add(2, 'FORM', 'LINEAGE-LINKED');
    w.add(1, 'CHAR', 'UTF-8');
  }
  w.add(1, '_FAMILY', family.name);

  const date = (level: number, raw: string) => {
    if (!raw) return;
    const out = dateOut(raw, version);
    w.add(level, 'DATE', out.value);
    if (out.phrase) w.add(level + 1, 'PHRASE', out.phrase);
  };
  const place = (level: number, id: string) => {
    const row = index.places.get(id);
    if (!row) return;
    w.add(level, 'PLAC', row.name);
    w.add(level + 1, '_PLACE', places.get(id)!);
  };
  const source = (level: number, id: string) => sources.has(id) && w.add(level, 'SOUR', sources.get(id)!);

  // Families: every pair with a union, and every set of parents.
  type Fam = { id: string; a: string; b: string; union: Family['union'][number] | null; kids: string[] };
  const fams: Fam[] = family.union.map((union, i) => ({ id: `@F${i + 1}@`, a: union.a, b: union.b, union, kids: [] }));
  const childIn = new Map<string, { fam: Fam; kind: ParentKind; sourceId: string }[]>();
  for (const person of family.person) {
    const groups = new Map<string, string[]>();
    for (const link of index.parentsOf.get(person.id) ?? []) {
      const key = `${link.kind}|${link.sourceId}`;
      groups.set(key, [...(groups.get(key) ?? []), link.parentId]);
    }
    for (const [key, ids] of groups) {
      const [kind, sourceId] = key.split('|') as [ParentKind, string];
      const rest = [...ids];
      while (rest.length) {
        const first = rest.shift()!;
        const mates = rest.filter((other) => fams.some((fam) => (fam.a === first && fam.b === other) || (fam.b === first && fam.a === other)));
        const second = mates[0] ?? rest[0] ?? '';
        if (second) rest.splice(rest.indexOf(second), 1);
        let fam = fams.find((item) => ((item.a === first && item.b === second) || (item.b === first && item.a === second)) && (second !== '' || !item.union));
        if (!fam) {
          fam = { id: `@F${fams.length + 1}@`, a: first, b: second, union: null, kids: [] };
          fams.push(fam);
        }
        if (!fam.kids.includes(person.id)) fam.kids.push(person.id);
        childIn.set(person.id, [...(childIn.get(person.id) ?? []), { fam, kind, sourceId }]);
      }
    }
  }

  for (const person of family.person) {
    w.add(0, 'INDI', '', people.get(person.id));
    const name = (surname: string, type: string) => {
      w.add(1, 'NAME', `${person.given.replaceAll('/', ' ')}${surname ? ` /${surname.replaceAll('/', ' ')}/` : ''}`.trim() || '//');
      if (person.given) w.add(2, 'GIVN', person.given);
      if (surname) w.add(2, 'SURN', surname);
      if (type) w.add(2, 'TYPE', seven ? type.toUpperCase() : type);
    };
    if (person.birthSurname) {
      name(person.birthSurname, 'birth');
      if (person.nickname) w.add(2, 'NICK', person.nickname);
      name(person.surname, 'married');
    } else {
      name(person.surname, '');
      if (person.nickname) w.add(2, 'NICK', person.nickname);
    }
    if (person.nativeName) {
      w.add(1, 'NAME', person.nativeName);
      w.add(2, 'TYPE', seven ? 'OTHER' : 'native');
      if (seven) w.add(3, 'PHRASE', 'native');
    }
    if (person.sex) w.add(1, 'SEX', { female: 'F', male: 'M', other: 'X' }[person.sex]);
    for (const event of index.eventsOf.get(person.id) ?? []) {
      const attribute = event.kind === 'occupation' || event.kind === 'education' || event.kind === 'residence';
      const inline = attribute && event.note && !event.note.includes('\n');
      const bare = !event.date && !event.placeId && !event.note && !event.sourceId;
      w.add(1, EVENT_TAGS[event.kind], inline ? event.note : bare && !attribute && event.kind !== 'military' && event.kind !== 'other' ? 'Y' : '');
      if (event.kind === 'military' || event.kind === 'other') w.add(2, 'TYPE', event.kind);
      date(2, event.date);
      place(2, event.placeId);
      if (event.note && !inline) w.add(2, 'NOTE', event.note);
      source(2, event.sourceId);
    }
    for (const { fam, kind, sourceId } of childIn.get(person.id) ?? []) {
      w.add(1, 'FAMC', fam.id);
      const known = ['birth', 'adoptive', 'foster'].includes(kind);
      w.add(2, 'PEDI', seven ? (known ? PEDI[kind].toUpperCase() : 'OTHER') : PEDI[kind]);
      if (seven && !known) w.add(3, 'PHRASE', PEDI[kind]);
      if (sourceId && sources.has(sourceId)) w.add(2, '_SOUR', sources.get(sourceId)!);
    }
    for (const fam of fams) if (fam.a === person.id || fam.b === person.id) w.add(1, 'FAMS', fam.id);
    for (const story of index.storiesOf.get(person.id) ?? []) w.add(1, seven ? 'SNOTE' : 'NOTE', stories.get(story.id)!);
    for (const mark of index.marksOf.get(person.id) ?? []) {
      if (!photos.has(mark.photoId)) continue;
      w.add(1, 'OBJE', photos.get(mark.photoId)!);
      w.add(2, '_POS', `${mark.x} ${mark.y}`);
    }
    if (person.note) w.add(1, 'NOTE', person.note);
    if (person.shown) w.add(1, '_SHOW', 'Y');
    for (const other of person.notSameAs.split(' ')) if (people.has(other)) w.add(1, '_NOTSAME', people.get(other)!);
  }

  for (const fam of fams) {
    w.add(0, 'FAM', '', fam.id);
    // GEDCOM has only these 2 roles. They say nothing about anyone here.
    if (people.has(fam.a)) w.add(1, 'HUSB', people.get(fam.a)!);
    if (people.has(fam.b)) w.add(1, 'WIFE', people.get(fam.b)!);
    for (const kid of fam.kids) w.add(1, 'CHIL', people.get(kid)!);
    if (!fam.union) {
      w.add(1, '_PARENTS', 'Y');
      continue;
    }
    const { union } = fam;
    if (union.kind === 'married') {
      w.add(1, 'MARR', union.start || union.placeId || union.sourceId ? '' : 'Y');
      date(2, union.start);
      place(2, union.placeId);
      source(2, union.sourceId);
    } else {
      w.add(1, 'EVEN');
      w.add(2, 'TYPE', union.kind);
      date(2, union.start);
      place(2, union.placeId);
      source(2, union.sourceId);
    }
    if (union.end) {
      w.add(1, union.kind === 'married' ? 'DIV' : '_ENDED');
      date(2, union.end);
    }
  }

  for (const story of family.story) {
    w.add(0, seven ? 'SNOTE' : 'NOTE', story.body, stories.get(story.id));
    w.add(1, '_TITLE', story.title);
    if (story.teller) w.add(1, '_TELLER', story.teller);
    if (story.date) w.add(1, '_DATE', formatDate(story.date));
    source(1, story.sourceId);
  }
  for (const photo of family.photo) {
    w.add(0, 'OBJE', '', photos.get(photo.id));
    const inline = photo.file.startsWith('data:');
    const file = inline ? `photo-${photos.get(photo.id)!.slice(2, -1)}.webp` : photo.file;
    w.add(1, 'FILE', file);
    w.add(2, 'FORM', seven ? 'image/webp' : 'webp');
    if (photo.caption) w.add(2, 'TITL', photo.caption);
    if (photo.alt) w.add(1, '_ALT', photo.alt);
    w.add(1, '_SIZE', `${photo.width} ${photo.height}`);
    if (photo.date) w.add(1, '_DATE', formatDate(photo.date));
    if (places.has(photo.placeId)) w.add(1, '_PLACE', places.get(photo.placeId)!);
    for (const mark of index.marksIn.get(photo.id) ?? []) if (!mark.personId) w.add(1, '_MARK', `${mark.x} ${mark.y}`);
  }
  for (const row of family.source) {
    w.add(0, 'SOUR', '', sources.get(row.id));
    w.add(1, 'TITL', row.title);
    if (row.kind) w.add(1, '_KIND', row.kind);
    if (row.detail) w.add(1, 'NOTE', row.detail);
  }
  for (const row of family.place) {
    w.add(0, '_PLACE', row.name, places.get(row.id));
    if (row.region) w.add(1, '_REGN', row.region);
    if (row.note) w.add(1, 'NOTE', row.note);
  }
  if (!seven) {
    w.add(0, 'SUBM', '', '@U1@');
    w.add(1, 'NAME', 'Headwaters');
  }
  w.add(0, 'TRLR');
  return `${seven ? '\uFEFF' : ''}${w.lines.join('\n')}\n`;
}

type Node = { line: number; tag: string; id: string; value: string; kids: Node[]; used?: boolean };
export type Unread = { line: number; text: string; about: string };
export type GedcomImport = {
  family: Family;
  version: string;
  counts: { people: number; unions: number; stories: number; photos: number; sources: number };
  /** Lines this app has no field for. They are kept in the person's notes. */
  unread: Unread[];
  /** Things to know before importing. */
  warnings: string[];
};

function parseTree(text: string): { roots: Node[]; unread: Unread[] } {
  const roots: Node[] = [];
  const unread: Unread[] = [];
  const stack: Node[] = [];
  const rows = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  rows.forEach((row, i) => {
    if (!row.trim()) return;
    const m = /^\s*(\d{1,2})(?: +(@[^@\s][^@]*@))? +([A-Za-z0-9_]+)(?: (.*))?$/.exec(row);
    const level = m ? Number(m[1]) : -1;
    if (!m || level > stack.length) {
      // Some programs wrap long notes without a tag. Keep the words.
      const last = stack[stack.length - 1];
      if (!m && last && /^(NOTE|CONT|CONC|TEXT|SNOTE)$/.test(last.tag)) last.value += `\n${row}`;
      else unread.push({ line: i + 1, text: row.trim().slice(0, 300), about: '' });
      return;
    }
    const value = m[4] ?? '';
    const node: Node = { line: i + 1, tag: m[3]!.toUpperCase(), id: m[2] ?? '', value: value.startsWith('@@') ? value.slice(1) : value, kids: [] };
    stack.length = level;
    if (level === 0) roots.push(node);
    else {
      const parent = stack[level - 1]!;
      if (node.tag === 'CONT') parent.value += `\n${node.value}`;
      else if (node.tag === 'CONC') parent.value += node.value;
      else parent.kids.push(node);
    }
    stack[level] = node.tag === 'CONT' || node.tag === 'CONC' ? stack[level - 1]! : node;
  });
  return { roots, unread };
}

function dateIn(node: Node | undefined): string {
  if (!node) return '';
  node.used = true;
  const phrase = node.kids.find((kid) => kid.tag === 'PHRASE');
  for (const kid of node.kids) if (kid.tag === 'PHRASE' || kid.tag === 'TIME') kid.used = true;
  if (phrase?.value) return formatDate(phrase.value);
  let value = node.value.trim().replace(/^@#DGREGORIAN@ */i, '').replace(/^GREGORIAN /i, '');
  const spoken = /^(?:INT .*?)?\((.*)\)$/i.exec(value);
  if (spoken) return formatDate(spoken[1]!);
  const span = (text: string) => {
    const m = /^(?:(\d{1,2}) )?(?:([A-Z]{3}) )?(\d{3,4})$/i.exec(text.trim());
    if (!m) return text.trim();
    const month = m[2] ? NAMES[MONTHS.indexOf(m[2].toUpperCase())] : '';
    return m[1] && month ? `${month} ${Number(m[1])}, ${m[3]}` : month ? `${month} ${m[3]}` : m[3]!;
  };
  const range = /^(?:BET|FROM) (.+) (?:AND|TO) (.+)$/i.exec(value);
  if (range) return formatDate(`between ${span(range[1]!)} and ${span(range[2]!)}`);
  const m = /^(ABT|CAL|EST|BEF|AFT|FROM|TO) (.+)$/i.exec(value);
  if (m) {
    const word = { ABT: 'about', CAL: 'about', EST: 'about', BEF: 'before', AFT: 'after', FROM: 'after', TO: 'before' }[m[1]!.toUpperCase()];
    return formatDate(`${word} ${span(m[2]!)}`);
  }
  value = span(value);
  return formatDate(value);
}

const KINDS: Record<string, EventKind> = { BIRT: 'birth', DEAT: 'death', RESI: 'residence', IMMI: 'immigration', EMIG: 'immigration', OCCU: 'occupation', EDUC: 'education', GRAD: 'education', BAPM: 'baptism', CHR: 'baptism', BURI: 'burial', CREM: 'burial' };
const NAMED_EVENTS: Record<string, string> = { EMIG: 'Left', GRAD: 'Graduated', CHR: 'Christened', CREM: 'Cremated', NATU: 'Became a citizen', CENS: 'In a census', RETI: 'Retired', WILL: 'Made a will', PROB: 'Will proved', CONF: 'Confirmed', ORDN: 'Ordained', ADOP: 'Adopted', FCOM: '1st communion', BARM: 'Bar mitzvah', BASM: 'Bat mitzvah', RELI: 'Religion', NATI: 'Nationality', TITL: 'Title', CAST: 'Community', PROP: 'Property', DSCR: 'Description', FACT: '', BLES: 'Blessed' };

export function importGedcom(raw: string): GedcomImport {
  const { roots, unread } = parseTree(raw);
  const family = emptyFamily('imported', '');
  const warnings: string[] = [];
  const head = roots.find((node) => node.tag === 'HEAD');
  const child = (node: Node | undefined, tag: string) => {
    const kid = node?.kids.find((item) => item.tag === tag);
    if (kid) kid.used = true;
    return kid;
  };
  const text = (node: Node | undefined) => cleanText(node?.value ?? '');
  if (!head && !roots.some((node) => node.tag === 'INDI')) throw new Error('This file is not a GEDCOM file. Look for one that ends in .ged.');
  const version = text(child(child(head, 'GEDC'), 'VERS')) || 'unknown';
  const charset = text(child(head, 'CHAR')).toUpperCase();
  if (charset && !['UTF-8', 'UNICODE', 'ASCII'].includes(charset)) warnings.push(`This file says its letters are in ${charset}. Check that names with accents look right.`);
  family.name = text(child(head, '_FAMILY'));

  const byRef = (tag: string) => new Map(roots.filter((node) => node.tag === tag && node.id).map((node) => [node.id, node]));
  const indis = byRef('INDI');
  const fams = byRef('FAM');
  const noteRecords = new Map([...byRef('NOTE'), ...byRef('SNOTE')]);
  const people = new Map<string, Person>();
  const sources = new Map<string, string>();
  const photos = new Map<string, string>();
  const placeRefs = new Map<string, string>();
  const placeNames = new Map<string, string>();
  const storyPeopleOf = new Map<string, string[]>();
  const extra = new Map<string, string[]>();

  const markUsed = (node: Node) => {
    node.used = true;
    node.kids.forEach(markUsed);
  };
  if (head) markUsed(head);

  for (const node of roots) {
    if (node.tag === '_PLACE') {
      const row = blank('place', { name: text(node), region: text(child(node, '_REGN')), note: text(child(node, 'NOTE')) });
      family.place.push(row);
      placeRefs.set(node.id, row.id);
      placeNames.set(row.name, row.id);
    }
    if (node.tag === 'SOUR') {
      const lines = ['AUTH', 'PUBL', 'TEXT'].map((tag) => text(child(node, tag))).filter(Boolean);
      const row = blank('source', { title: text(child(node, 'TITL')) || text(child(node, 'ABBR')) || 'Untitled source', kind: text(child(node, '_KIND')), detail: [text(child(node, 'NOTE')), ...lines].filter(Boolean).join('\n') });
      family.source.push(row);
      sources.set(node.id, row.id);
    }
    if (node.tag === 'INDI') {
      const row = blank('person', {});
      family.person.push(row);
      people.set(node.id, row);
    }
  }
  const place = (node: Node | undefined): string => {
    if (!node) return '';
    const known = placeRefs.get(child(node, '_PLACE')?.value.trim() ?? '');
    if (known) return known;
    const name = text(node).replace(/\s*,\s*/g, ', ').replace(/^(, )+|(, )+$/g, '');
    if (!name) return '';
    const existing = placeNames.get(name);
    if (existing) return existing;
    const row = blank('place', { name });
    family.place.push(row);
    placeNames.set(name, row.id);
    return row.id;
  };
  const source = (node: Node | undefined): string => {
    if (!node) return '';
    const known = sources.get(node.value.trim());
    if (known) return known;
    if (!text(node)) return '';
    const row = blank('source', { title: text(node).slice(0, 200) });
    family.source.push(row);
    return row.id;
  };
  const notes = (node: Node): string => {
    const list: string[] = [];
    for (const kid of node.kids) {
      if (kid.tag !== 'NOTE' && kid.tag !== 'SNOTE') continue;
      kid.used = true;
      const record = noteRecords.get(kid.value.trim());
      list.push(record ? cleanText(record.value) : text(kid));
      if (record) record.used = true;
    }
    return list.filter(Boolean).join('\n');
  };
  const eventFrom = (node: Node, personId: string, kind: EventKind, prefix = ''): FamilyEvent => {
    node.used = true;
    const value = /^Y$/i.test(node.value.trim()) ? '' : text(node);
    const cause = text(child(node, 'CAUS'));
    const row = blank('event', {
      personId,
      kind,
      date: dateIn(child(node, 'DATE')),
      placeId: place(child(node, 'PLAC')),
      sourceId: source(child(node, 'SOUR')),
      note: [prefix, value, notes(node), cause && `Cause: ${cause}`].filter(Boolean).join(prefix ? '. ' : '\n')
    });
    return row;
  };

  for (const [ref, node] of indis) {
    const row = people.get(ref)!;
    node.used = true;
    const names = node.kids.filter((kid) => kid.tag === 'NAME');
    let named = false;
    for (const name of names) {
      name.used = true;
      const type = text(child(name, 'TYPE')).toLowerCase();
      const phrase = text(child(child(name, 'TYPE'), 'PHRASE')).toLowerCase();
      const m = /^([^/]*)(?:\/([^/]*)\/?)?(.*)$/s.exec(cleanText(name.value));
      const given = text(child(name, 'GIVN')) || `${m?.[1] ?? ''} ${m?.[3] ?? ''}`.replace(/\s+/g, ' ').trim();
      const surname = text(child(name, 'SURN')) || (m?.[2] ?? '').trim();
      const nick = text(child(name, 'NICK'));
      if (nick && !row.nickname) row.nickname = nick;
      if (type === 'native' || phrase === 'native') {
        row.nativeName = cleanText(name.value).replaceAll('/', '').trim();
        continue;
      }
      if (type === 'married' && named) {
        if (surname !== row.surname) row.birthSurname ||= row.surname;
        row.surname = surname;
        continue;
      }
      if (!named) {
        row.given = given;
        row.surname = surname;
        if (type === 'birth' && names.some((other) => text(other.kids.find((kid) => kid.tag === 'TYPE')).toLowerCase() === 'married')) row.birthSurname = surname;
        named = true;
        continue;
      }
      extra.set(row.id, [...(extra.get(row.id) ?? []), `Also written ${`${given} ${surname}`.trim()}.`]);
    }
    const sex = text(child(node, 'SEX')).toUpperCase();
    row.sex = sex === 'F' ? 'female' : sex === 'M' ? 'male' : sex === 'X' ? 'other' : '';
    const own: string[] = [];
    for (const kid of node.kids) {
      if (kid.used) continue;
      if (kid.tag === 'EVEN') {
        const type = text(child(kid, 'TYPE'));
        const known = type === 'military' || type === 'other';
        family.event.push(eventFrom(kid, row.id, type.toLowerCase().startsWith('milit') ? 'military' : 'other', known ? '' : type));
      } else if (KINDS[kid.tag] || kid.tag in NAMED_EVENTS) {
        const type = kid.tag === 'FACT' ? text(child(kid, 'TYPE')) : (NAMED_EVENTS[kid.tag] ?? '');
        family.event.push(eventFrom(kid, row.id, KINDS[kid.tag] ?? 'other', type));
      } else if (kid.tag === 'NOTE' || kid.tag === 'SNOTE') {
        kid.used = true;
        const pointer = kid.value.trim();
        if (noteRecords.has(pointer)) storyPeopleOf.set(pointer, [...(storyPeopleOf.get(pointer) ?? []), row.id]);
        else if (text(kid)) own.push(text(kid));
      } else if (kid.tag === '_SHOW') {
        kid.used = true;
        row.shown = true;
      } else if (kid.tag === '_NOTSAME') {
        kid.used = true;
        row.notSameAs = `${row.notSameAs} ${people.get(kid.value.trim())?.id ?? ''}`.trim();
      } else if (kid.tag === 'FAMS' || kid.tag === 'FAMC' || kid.tag === 'OBJE') continue;
      else if (kid.tag === 'SOUR') {
        kid.used = true;
        const id = source(kid);
        const title = family.source.find((item) => item.id === id)?.title;
        if (title) extra.set(row.id, [...(extra.get(row.id) ?? []), `Source: ${title}.`]);
      } else if (['CHAN', 'CREA', 'UID', '_UID', 'RIN', 'AFN', 'RFN', 'REFN', 'EXID'].includes(kid.tag)) markUsed(kid);
    }
    row.note = own.join('\n\n');
  }

  for (const node of roots) {
    if (node.tag !== 'OBJE' || !node.id) continue;
    node.used = true;
    const file = child(node, 'FILE');
    child(file, 'FORM');
    const [width = 0, height = 0] = text(child(node, '_SIZE')).split(' ').map(Number);
    const row = blank('photo', {
      file: cleanText(file?.value ?? ''),
      width: width || 0,
      height: height || 0,
      caption: text(child(file, 'TITL')) || text(child(node, 'TITL')),
      alt: text(child(node, '_ALT')),
      date: formatDate(text(child(node, '_DATE'))),
      placeId: placeRefs.get(child(node, '_PLACE')?.value.trim() ?? '') ?? ''
    });
    family.photo.push(row);
    photos.set(node.id, row.id);
    for (const kid of node.kids) {
      if (kid.tag !== '_MARK') continue;
      kid.used = true;
      const [x = 0.5, y = 0.5] = kid.value.split(' ').map(Number);
      family.mark.push(blank('mark', { photoId: row.id, x: x || 0, y: y || 0 }));
    }
  }
  let loose = 0;
  for (const [ref, node] of indis) {
    for (const kid of node.kids) {
      if (kid.tag !== 'OBJE') continue;
      const photoId = photos.get(kid.value.trim());
      if (!photoId) {
        loose += 1;
        continue;
      }
      kid.used = true;
      const [x = 0.5, y = 0.5] = (child(kid, '_POS')?.value ?? '0.5 0.5').split(' ').map(Number);
      family.mark.push(blank('mark', { photoId, personId: people.get(ref)!.id, x: x || 0, y: y || 0 }));
    }
  }
  if (family.photo.length || loose) warnings.push('GEDCOM files name photos but don\'t contain them. Add the picture files again after importing.');

  const spouseOf = new Map<string, string[]>();
  for (const [person, node] of indis) {
    for (const kid of node.kids) {
      const ref = kid.value.trim();
      if (kid.tag !== 'FAMS' || !fams.has(ref)) continue;
      kid.used = true;
      spouseOf.set(ref, [...(spouseOf.get(ref) ?? []), person]);
    }
  }
  for (const [ref, node] of fams) {
    node.used = true;
    const partners = node.kids.filter((kid) => kid.tag === 'HUSB' || kid.tag === 'WIFE');
    partners.forEach((kid) => (kid.used = true));
    const refs = partners.map((kid) => kid.value.trim());
    // Some files name the partner only from the person's side.
    for (const pointer of spouseOf.get(ref) ?? []) if (!refs.includes(pointer)) refs.push(pointer);
    const ids = refs.map((item) => people.get(item)?.id ?? '').filter(Boolean);
    const onlyParents = Boolean(child(node, '_PARENTS'));
    if (!onlyParents && ids.length) {
      const marr = child(node, 'MARR');
      const even = node.kids.find((kid) => kid.tag === 'EVEN' && ['partners', 'unknown'].includes(text(kid.kids.find((item) => item.tag === 'TYPE')).toLowerCase()));
      const div = child(node, 'DIV') ?? child(node, '_ENDED');
      const start = marr ?? even;
      if (even) {
        even.used = true;
        child(even, 'TYPE');
      }
      if (ids.length > 1 || marr || even) {
        const type = text(even?.kids.find((kid) => kid.tag === 'TYPE')).toLowerCase();
        const startNotes = start ? notes(start) : '';
        family.union.push(
          blank('union', {
            a: ids[0] ?? '',
            b: ids[1] ?? '',
            kind: marr ? 'married' : type === 'partners' ? 'partners' : 'unknown',
            start: dateIn(child(start, 'DATE')),
            placeId: place(child(start, 'PLAC')),
            sourceId: source(child(start, 'SOUR')),
            end: div ? dateIn(child(div, 'DATE')) || 'date not known' : ''
          })
        );
        if (startNotes) extra.set(ids[0]!, [...(extra.get(ids[0]!) ?? []), `Marriage: ${startNotes}`]);
      }
    }
    // Children listed on the family, and children who point at it.
    const kids = new Set<string>();
    for (const kid of node.kids) {
      if (kid.tag !== 'CHIL') continue;
      kid.used = true;
      kids.add(kid.value.trim());
    }
    for (const [childRef, childNode] of indis) if (childNode.kids.some((kid) => kid.tag === 'FAMC' && kid.value.trim() === ref)) kids.add(childRef);
    for (const childRef of kids) {
      const row = people.get(childRef);
      if (!row) {
        unread.push({ line: node.line, text: `CHIL ${childRef}`, about: 'A child who isn\'t in this file' });
        continue;
      }
      const pointers = indis.get(childRef)!.kids.filter((kid) => kid.tag === 'FAMC' && kid.value.trim() === ref);
      const each = pointers.length ? pointers : [undefined];
      for (const pointer of each) {
        if (pointer) pointer.used = true;
        const pedi = child(pointer, 'PEDI');
        const word = (text(child(pedi, 'PHRASE')) || text(pedi) || 'birth').toLowerCase();
        const kind: ParentKind = word.startsWith('adopt') ? 'adoptive' : word.startsWith('foster') ? 'foster' : word.startsWith('step') ? 'step' : word === 'birth' ? 'birth' : 'unknown';
        const sourceId = source(child(pointer, '_SOUR'));
        for (const parentId of ids) {
          if (!family.parent.some((link) => link.childId === row.id && link.parentId === parentId && link.kind === kind)) {
            family.parent.push(blank('parent', { childId: row.id, parentId, kind, sourceId }));
          }
        }
      }
    }
    const about = ids.map((id) => fullName(family.person.find((row) => row.id === id))).join(' and ');
    for (const kid of node.kids) {
      if (kid.used || ['CHAN', 'CREA', 'UID', '_UID', 'RIN', 'NCHI', 'REFN', 'EXID'].includes(kid.tag)) continue;
      if (kid.tag === 'NOTE' || kid.tag === 'SNOTE') {
        kid.used = true;
        const note = cleanText(noteRecords.get(kid.value.trim())?.value ?? kid.value);
        const record = noteRecords.get(kid.value.trim());
        if (record) record.used = true;
        if (note && ids[0]) extra.set(ids[0], [...(extra.get(ids[0]) ?? []), note]);
        continue;
      }
      report(kid, about || 'A family without names', ids[0]);
    }
    for (const kid of node.kids) if (kid.used) leftovers(kid, about, ids[0]);
  }

  for (const [ref, node] of noteRecords) {
    const linked = storyPeopleOf.get(ref) ?? [];
    const title = text(child(node, '_TITLE'));
    if (!title && !linked.length) {
      if (!node.used && cleanText(node.value)) unread.push({ line: node.line, text: cleanText(node.value).slice(0, 300), about: 'A note that nobody points to' });
      node.used = true;
      continue;
    }
    const body = cleanText(node.value);
    const line = body.split('\n')[0]!;
    family.story.push(
      blank('story', {
        title: title || (line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line) || 'A note',
        body,
        teller: text(child(node, '_TELLER')),
        date: formatDate(text(child(node, '_DATE'))),
        people: linked.join(' '),
        sourceId: source(child(node, 'SOUR'))
      })
    );
    node.used = true;
  }

  for (const [ref, node] of indis) {
    const row = people.get(ref)!;
    const about = fullName(row);
    for (const kid of node.kids) {
      if (!kid.used) report(kid, about, row.id);
      else leftovers(kid, about, row.id);
    }
  }
  for (const node of roots) {
    if (node.used || ['HEAD', 'TRLR', 'SUBM', 'SUBN', 'SOUR', '_PLACE', 'REPO', 'NOTE', 'SNOTE'].includes(node.tag)) continue;
    report(node, '', undefined);
  }

  /** Lists a line that has no field here, and keeps it in the notes. */
  function report(node: Node, about: string, personId: string | undefined) {
    const words = `${node.tag}${node.value ? ` ${node.value}` : ''}${node.kids.length ? ` (${node.kids.map((kid) => `${kid.tag} ${kid.value}`.trim()).join(', ')})` : ''}`;
    unread.push({ line: node.line, text: cleanText(words).slice(0, 300), about });
    if (personId) extra.set(personId, [...(extra.get(personId) ?? []), `From the imported file: ${cleanText(words)}`]);
  }
  function leftovers(node: Node, about: string, personId: string | undefined) {
    for (const kid of node.kids) {
      if (kid.used) leftovers(kid, about, personId);
      else if (!['CHAN', 'STAT', 'FORM', 'TYPE', 'PAGE', 'QUAY', 'DATA', 'NPFX', 'NSFX', 'SPFX', 'GIVN', 'SURN', 'MAP', 'LATI', 'LONG', 'AGE', 'HUSB', 'WIFE', 'TRAN'].includes(kid.tag)) report(kid, `${about}, ${node.tag}`, personId);
      else if (kid.value.trim() || kid.kids.length) report(kid, `${about}, ${node.tag}`, personId);
    }
  }
  for (const [id, lines] of extra) {
    const row = family.person.find((person) => person.id === id);
    if (row) row.note = [row.note, ...lines].filter(Boolean).join('\n');
  }
  unread.sort((a, b) => a.line - b.line);
  return {
    family,
    version,
    counts: { people: family.person.length, unions: family.union.length, stories: family.story.length, photos: family.photo.length, sources: family.source.length },
    unread,
    warnings
  };
}

