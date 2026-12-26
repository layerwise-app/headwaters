import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { Op } from '~/domain/types';

// Better Auth tables. After adding an auth plugin, run
// `pnpm run auth:generate --yes`, copy only its new tables and columns from the
// generated `auth-schema.ts` into this section, then delete that file.

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' })
    .notNull()
    .default(false),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
  role: text('role'),
  banned: integer('banned', { mode: 'boolean' }).default(false),
  banReason: text('ban_reason'),
  banExpires: integer('ban_expires', { mode: 'timestamp' })
});

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  impersonatedBy: text('impersonated_by')
});

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: integer('access_token_expires_at', {
    mode: 'timestamp'
  }),
  refreshTokenExpiresAt: integer('refresh_token_expires_at', {
    mode: 'timestamp'
  }),
  scope: text('scope'),
  password: text('password'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull()
});

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' }).$defaultFn(
    () => new Date()
  ),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).$defaultFn(
    () => new Date()
  )
});

// Headwaters. Each family keeps its people, unions, and the rest as rows. IDs
// are made in the browser, so every key starts with the family.

const created = () =>
  integer('created_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date());

export const family = sqliteTable('family', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdBy: text('created_by')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  createdAt: created(),
  /** Counts changes, so an open page can tell that there is something new. */
  version: integer('version').notNull().default(0),
  readerToken: text('reader_token').unique(),
  readerSince: integer('reader_since', { mode: 'timestamp' })
});

export const member = sqliteTable(
  'member',
  {
    familyId: text('family_id')
      .notNull()
      .references(() => family.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['keeper', 'relative', 'reader'] }).notNull(),
    /** The member's own place in the river. */
    personId: text('person_id').notNull().default(''),
    createdAt: created()
  },
  (table) => [primaryKey({ columns: [table.familyId, table.userId] }), index('member_user_idx').on(table.userId)]
);

const inFamily = {
  id: text('id').notNull(),
  familyId: text('family_id')
    .notNull()
    .references(() => family.id, { onDelete: 'cascade' })
};
const words = (name: string) => text(name).notNull().default('');

export const person = sqliteTable(
  'person',
  {
    ...inFamily,
    given: words('given'),
    surname: words('surname'),
    birthSurname: words('birth_surname'),
    nickname: words('nickname'),
    nativeName: words('native_name'),
    sex: words('sex'),
    shown: integer('shown', { mode: 'boolean' }).notNull().default(false),
    notSameAs: words('not_same_as'),
    note: words('note')
  },
  (table) => [primaryKey({ columns: [table.familyId, table.id] })]
);

export const union = sqliteTable(
  'partnership',
  {
    ...inFamily,
    a: words('a'),
    b: words('b'),
    kind: words('kind'),
    start: words('start'),
    end: words('end'),
    placeId: words('place_id'),
    sourceId: words('source_id')
  },
  (table) => [primaryKey({ columns: [table.familyId, table.id] })]
);

export const parent = sqliteTable(
  'parent_link',
  {
    ...inFamily,
    childId: words('child_id'),
    parentId: words('parent_id'),
    kind: words('kind'),
    sourceId: words('source_id')
  },
  (table) => [primaryKey({ columns: [table.familyId, table.id] })]
);

export const event = sqliteTable(
  'event',
  {
    ...inFamily,
    personId: words('person_id'),
    kind: words('kind'),
    date: words('date'),
    placeId: words('place_id'),
    note: words('note'),
    sourceId: words('source_id')
  },
  (table) => [primaryKey({ columns: [table.familyId, table.id] })]
);

export const place = sqliteTable(
  'place',
  { ...inFamily, name: words('name'), region: words('region'), note: words('note') },
  (table) => [primaryKey({ columns: [table.familyId, table.id] })]
);

export const story = sqliteTable(
  'story',
  {
    ...inFamily,
    title: words('title'),
    body: words('body'),
    teller: words('teller'),
    date: words('date'),
    people: words('people'),
    sourceId: words('source_id')
  },
  (table) => [primaryKey({ columns: [table.familyId, table.id] })]
);

export const photo = sqliteTable(
  'photo',
  {
    ...inFamily,
    /** A Storage key. Never a URL. */
    file: words('file'),
    width: integer('width').notNull().default(0),
    height: integer('height').notNull().default(0),
    date: words('date'),
    placeId: words('place_id'),
    caption: words('caption'),
    alt: words('alt')
  },
  (table) => [primaryKey({ columns: [table.familyId, table.id] })]
);

export const mark = sqliteTable(
  'photo_mark',
  {
    ...inFamily,
    photoId: words('photo_id'),
    personId: words('person_id'),
    x: real('x').notNull().default(0),
    y: real('y').notNull().default(0)
  },
  (table) => [primaryKey({ columns: [table.familyId, table.id] })]
);

export const source = sqliteTable(
  'source',
  { ...inFamily, title: words('title'), kind: words('kind'), detail: words('detail') },
  (table) => [primaryKey({ columns: [table.familyId, table.id] })]
);

/** Who changed what, when, and what was there before. */
export const change = sqliteTable(
  'change',
  {
    ...inFamily,
    /** Counts up inside a family, in the order changes were made. */
    number: integer('number').notNull(),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    byName: words('by_name'),
    summary: words('summary'),
    ops: text('ops', { mode: 'json' }).$type<Op[]>().notNull(),
    undoes: words('undoes'),
    undone: integer('undone', { mode: 'boolean' }).notNull().default(false),
    createdAt: created()
  },
  (table) => [primaryKey({ columns: [table.familyId, table.id] }), uniqueIndex('change_number_idx').on(table.familyId, table.number)]
);

/** A link that adds 1 person to a family. Only its hash is kept. */
export const invitation = sqliteTable(
  'invitation',
  {
    id: text('id').primaryKey(),
    familyId: inFamily.familyId,
    tokenHash: text('token_hash').notNull().unique(),
    role: text('role', { enum: ['relative', 'reader'] }).notNull(),
    name: words('name'),
    email: words('email'),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: created(),
    expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
    usedAt: integer('used_at', { mode: 'timestamp' }),
    usedBy: text('used_by').references(() => user.id, { onDelete: 'set null' }),
    cancelledAt: integer('cancelled_at', { mode: 'timestamp' })
  },
  (table) => [index('invitation_family_idx').on(table.familyId)]
);

export type AskQuestion = { id: string; text: string; personId: string; photoId: string };

/** A page with questions for 1 relative, opened with a private link. */
export const ask = sqliteTable(
  'ask',
  {
    id: text('id').primaryKey(),
    familyId: inFamily.familyId,
    token: text('token').notNull().unique(),
    name: words('name'),
    email: words('email'),
    greeting: words('greeting'),
    questions: text('questions', { mode: 'json' }).$type<AskQuestion[]>().notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    fromName: words('from_name'),
    createdAt: created(),
    closedAt: integer('closed_at', { mode: 'timestamp' })
  },
  (table) => [index('ask_family_idx').on(table.familyId)]
);

export const answer = sqliteTable(
  'answer',
  {
    id: text('id').primaryKey(),
    familyId: inFamily.familyId,
    askId: text('ask_id')
      .notNull()
      .references(() => ask.id, { onDelete: 'cascade' }),
    questionId: words('question_id'),
    text: words('text'),
    status: text('status', { enum: ['waiting', 'kept', 'declined'] })
      .notNull()
      .default('waiting'),
    createdAt: created()
  },
  (table) => [index('answer_family_idx').on(table.familyId), index('answer_ask_idx').on(table.askId)]
);

/** Every email this app tried to send, for the daily limit. */
export const emailLog = sqliteTable(
  'email_log',
  {
    id: text('id').primaryKey(),
    day: text('day').notNull(),
    kind: text('kind').notNull(),
    /** A hash, so the log holds no addresses. */
    toHash: text('to_hash').notNull(),
    createdAt: created()
  },
  (table) => [index('email_log_day_idx').on(table.day)]
);
