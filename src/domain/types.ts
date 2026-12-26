// The family as plain data. The same shapes are used in the browser, in the
// sample files, and on the server, where each list is a table.

export type Sex = 'female' | 'male' | 'other' | '';
export type ParentKind = 'birth' | 'adoptive' | 'step' | 'foster' | 'unknown';
export type UnionKind = 'married' | 'partners' | 'unknown';
export type EventKind =
  | 'birth'
  | 'death'
  | 'residence'
  | 'immigration'
  | 'occupation'
  | 'military'
  | 'education'
  | 'baptism'
  | 'burial'
  | 'other';

export type Person = {
  id: string;
  given: string;
  surname: string;
  birthSurname: string;
  nickname: string;
  /** The name as its owner wrote it, in its own order and alphabet. */
  nativeName: string;
  sex: Sex;
  /** Keeper's choice: show this living person on public and reader links. */
  shown: boolean;
  /** Two people who look alike in the record but are not the same. */
  notSameAs: string;
  note: string;
};

export type Union = {
  id: string;
  /** Empty when that partner isn't known. */
  a: string;
  b: string;
  kind: UnionKind;
  start: string;
  end: string;
  placeId: string;
  sourceId: string;
};

export type ParentLink = {
  id: string;
  childId: string;
  parentId: string;
  kind: ParentKind;
  sourceId: string;
};

export type FamilyEvent = {
  id: string;
  personId: string;
  kind: EventKind;
  /** Written the way people say it: "about 1890", "spring 1945". */
  date: string;
  placeId: string;
  note: string;
  sourceId: string;
};

export type Place = {
  id: string;
  name: string;
  /** Groups places on the map key, such as "Cleveland". */
  region: string;
  note: string;
};

export type Story = {
  id: string;
  title: string;
  body: string;
  teller: string;
  date: string;
  /** Space-separated person IDs. */
  people: string;
  sourceId: string;
};

export type Photo = {
  id: string;
  /** A Storage key, a file in public/, or a data URL before signing up. */
  file: string;
  width: number;
  height: number;
  date: string;
  placeId: string;
  caption: string;
  alt: string;
};

/** Someone marked in a photo. An empty person asks "Who is this?" */
export type Mark = {
  id: string;
  photoId: string;
  personId: string;
  x: number;
  y: number;
};

export type Source = {
  id: string;
  title: string;
  kind: string;
  detail: string;
};

export type Tables = {
  person: Person;
  union: Union;
  parent: ParentLink;
  event: FamilyEvent;
  place: Place;
  story: Story;
  photo: Photo;
  mark: Mark;
  source: Source;
};
export type TableName = keyof Tables;

export type Family = {
  id: string;
  name: string;
} & { [K in TableName]: Tables[K][] };

export const TABLES: TableName[] = [
  'person',
  'union',
  'parent',
  'event',
  'place',
  'story',
  'photo',
  'mark',
  'source'
];

type FieldSpec = { type: 'text' | 'number' | 'flag'; max?: number; of?: string[] };

/** Every field a change may touch, with its type and longest length. */
export const FIELDS: { [K in TableName]: Record<Exclude<keyof Tables[K], 'id'>, FieldSpec> } = {
  person: {
    given: { type: 'text', max: 120 },
    surname: { type: 'text', max: 120 },
    birthSurname: { type: 'text', max: 120 },
    nickname: { type: 'text', max: 80 },
    nativeName: { type: 'text', max: 200 },
    sex: { type: 'text', of: ['female', 'male', 'other', ''] },
    shown: { type: 'flag' },
    notSameAs: { type: 'text', max: 2000 },
    note: { type: 'text', max: 8000 }
  },
  union: {
    a: { type: 'text', max: 40 },
    b: { type: 'text', max: 40 },
    kind: { type: 'text', of: ['married', 'partners', 'unknown'] },
    start: { type: 'text', max: 80 },
    end: { type: 'text', max: 80 },
    placeId: { type: 'text', max: 40 },
    sourceId: { type: 'text', max: 40 }
  },
  parent: {
    childId: { type: 'text', max: 40 },
    parentId: { type: 'text', max: 40 },
    kind: { type: 'text', of: ['birth', 'adoptive', 'step', 'foster', 'unknown'] },
    sourceId: { type: 'text', max: 40 }
  },
  event: {
    personId: { type: 'text', max: 40 },
    kind: {
      type: 'text',
      of: ['birth', 'death', 'residence', 'immigration', 'occupation', 'military', 'education', 'baptism', 'burial', 'other']
    },
    date: { type: 'text', max: 80 },
    placeId: { type: 'text', max: 40 },
    note: { type: 'text', max: 4000 },
    sourceId: { type: 'text', max: 40 }
  },
  place: {
    name: { type: 'text', max: 200 },
    region: { type: 'text', max: 80 },
    note: { type: 'text', max: 2000 }
  },
  story: {
    title: { type: 'text', max: 160 },
    body: { type: 'text', max: 20000 },
    teller: { type: 'text', max: 120 },
    date: { type: 'text', max: 80 },
    people: { type: 'text', max: 2000 },
    sourceId: { type: 'text', max: 40 }
  },
  photo: {
    file: { type: 'text', max: 4_000_000 },
    width: { type: 'number' },
    height: { type: 'number' },
    date: { type: 'text', max: 80 },
    placeId: { type: 'text', max: 40 },
    caption: { type: 'text', max: 400 },
    alt: { type: 'text', max: 400 }
  },
  mark: {
    photoId: { type: 'text', max: 40 },
    personId: { type: 'text', max: 40 },
    x: { type: 'number' },
    y: { type: 'number' }
  },
  source: {
    title: { type: 'text', max: 200 },
    kind: { type: 'text', max: 80 },
    detail: { type: 'text', max: 4000 }
  }
};

type Value = string | number | boolean;
export type Fields = Record<string, Value>;

/**
 * One step of a change. `was: null` adds a row, `set: null` removes it, and
 * otherwise only the named fields change.
 */
export type Op = {
  table: TableName;
  id: string;
  set: Fields | null;
  was: Fields | null;
};

export type Change = {
  id: string;
  at: number;
  by: string;
  byName: string;
  summary: string;
  ops: Op[];
  /** The change this one undid. */
  undoes?: string;
  undone?: boolean;
};

export type Role = 'keeper' | 'relative' | 'reader';

export function emptyFamily(id: string, name: string): Family {
  return {
    id,
    name,
    person: [],
    union: [],
    parent: [],
    event: [],
    place: [],
    story: [],
    photo: [],
    mark: [],
    source: []
  };
}

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';
export function newId(length = 16): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => ALPHABET[byte % 32]).join('');
}

const BLANK: { [K in TableName]: Omit<Tables[K], 'id'> } = {
  person: { given: '', surname: '', birthSurname: '', nickname: '', nativeName: '', sex: '', shown: false, notSameAs: '', note: '' },
  union: { a: '', b: '', kind: 'married', start: '', end: '', placeId: '', sourceId: '' },
  parent: { childId: '', parentId: '', kind: 'birth', sourceId: '' },
  event: { personId: '', kind: 'other', date: '', placeId: '', note: '', sourceId: '' },
  place: { name: '', region: '', note: '' },
  story: { title: '', body: '', teller: '', date: '', people: '', sourceId: '' },
  photo: { file: '', width: 0, height: 0, date: '', placeId: '', caption: '', alt: '' },
  mark: { photoId: '', personId: '', x: 0.5, y: 0.5 },
  source: { title: '', kind: '', detail: '' }
};

export function blank<K extends TableName>(table: K, values: Partial<Tables[K]>): Tables[K] {
  return { id: newId(), ...BLANK[table], ...values } as Tables[K];
}
