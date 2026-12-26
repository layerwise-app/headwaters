import { and, count, desc, eq, getTableColumns, sql, type SQL } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { config } from '~/config';
import * as schema from '~/db/schema';
import { applyOps, checkOps, undoOps, type Clash } from '~/domain/changes';
import { cleanOps, cleanText } from '~/domain/clean';
import { redactLiving } from '~/domain/privacy';
import { newProblems, type Problem } from '~/domain/rules';
import { emptyFamily, newId, TABLES, type Change, type Family, type Op, type Role, type TableName } from '~/domain/types';
import { AppError, isToken, randomToken, writeAll, type Actor, type Context, type Database } from './context';

const TABLE: Record<TableName, SQLiteTable> = {
  person: schema.person,
  union: schema.union,
  parent: schema.parent,
  event: schema.event,
  place: schema.place,
  story: schema.story,
  photo: schema.photo,
  mark: schema.mark,
  source: schema.source
};
const RANK: Record<Role, number> = { reader: 0, relative: 1, keeper: 2 };

/** The caller's role, or an error. Every function below starts here. */
export async function requireRole(db: Database, actor: Actor | null, familyId: string, least: Role): Promise<Role> {
  if (!actor) throw new AppError('Sign in to continue.', 'signed-out');
  const [row] = await db
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(and(eq(schema.member.familyId, familyId), eq(schema.member.userId, actor.id)));
  if (!row) throw new AppError('This family isn\'t here, or it isn\'t shared with you.', 'not-found');
  if (RANK[row.role] < RANK[least]) {
    throw new AppError(least === 'keeper' ? 'Only the keeper of this family can do that.' : 'Readers can look but not change. Ask the keeper to make you a relative.', 'not-allowed');
  }
  return row.role;
}

/** Everything in a family, straight from the tables. Never send this out unchecked. */
export async function loadFamily(db: Database, familyId: string): Promise<{ family: Family; version: number }> {
  const [row] = await db.select({ name: schema.family.name, version: schema.family.version }).from(schema.family).where(eq(schema.family.id, familyId));
  if (!row) throw new AppError('This family isn\'t here any more.', 'not-found');
  const family = emptyFamily(familyId, row.name);
  await Promise.all(
    TABLES.map(async (name) => {
      const table = TABLE[name];
      const { familyId: owner, ...columns } = getTableColumns(table) as Record<string, never>;
      const rows = await db.select(columns).from(table).where(eq(owner!, familyId)).orderBy(sql`rowid`);
      (family as Record<TableName, unknown>)[name] = rows;
    })
  );
  return { family, version: row.version };
}

/** Whole rows go in as 1 JSON value, so a big import is still a few statements. */
function upsertRows(name: TableName, familyId: string, rows: object[]): SQL[] {
  const table = TABLE[name];
  const columns = Object.entries(getTableColumns(table) as Record<string, { name: string }>);
  const statements: SQL[] = [];
  const target = sql.join(columns.map(([, column]) => sql.identifier(column.name)), sql`, `);
  const values = sql.join(
    columns.map(([key]) => (key === 'familyId' ? sql`${familyId}` : sql`json_extract(value, ${`$.${key}`})`)),
    sql`, `
  );
  const updates = sql.join(
    columns.filter(([key]) => key !== 'familyId' && key !== 'id').map(([, column]) => sql`${sql.identifier(column.name)} = excluded.${sql.identifier(column.name)}`),
    sql`, `
  );
  for (const part of splitBySize(rows, 900_000)) {
    statements.push(sql`INSERT INTO ${table} (${target}) SELECT ${values} FROM json_each(${JSON.stringify(part)}) WHERE true ON CONFLICT (family_id, id) DO UPDATE SET ${updates}`);
  }
  return statements;
}
export function splitBySize<T>(rows: T[], most: number): T[][] {
  const parts: T[][] = [];
  let part: T[] = [];
  let size = 0;
  for (const row of rows) {
    const length = JSON.stringify(row).length * 1.1;
    if (part.length && size + length > most) {
      parts.push(part);
      part = [];
      size = 0;
    }
    part.push(row);
    size += length;
  }
  if (part.length) parts.push(part);
  return parts;
}

function statementsFor(familyId: string, after: Family, ops: Op[]): SQL[] {
  const statements: SQL[] = [];
  for (const name of TABLES) {
    const touched = new Set(ops.filter((op) => op.table === name).map((op) => op.id));
    if (!touched.size) continue;
    const rows = (after[name] as { id: string }[]).filter((row) => touched.has(row.id));
    const gone = [...touched].filter((id) => !rows.some((row) => row.id === id));
    if (rows.length) statements.push(...upsertRows(name, familyId, rows));
    if (gone.length) statements.push(sql`DELETE FROM ${TABLE[name]} WHERE family_id = ${familyId} AND id IN (SELECT value FROM json_each(${JSON.stringify(gone)}))`);
  }
  return statements;
}

function checkLimits(family: Family) {
  const { limits } = config;
  if (family.person.length > limits.people) throw new AppError(`A family can hold ${limits.people.toLocaleString('en-US')} people.`, 'limit');
  if (family.story.length > limits.stories) throw new AppError(`A family can hold ${limits.stories.toLocaleString('en-US')} stories.`, 'limit');
  if (family.photo.length > limits.photos) throw new AppError(`A family can hold ${limits.photos} photos.`, 'limit');
}

/** Photos may only point at this family's own files. */
function checkFiles(familyId: string, ops: Op[]) {
  for (const op of ops) {
    if (op.table !== 'photo' || typeof op.set?.file !== 'string') continue;
    const { file } = op.set;
    if (file.startsWith(`families/${familyId}/`) || file.startsWith('missing:')) continue;
    op.set.file = `missing:${file.startsWith('data:') ? 'photo' : (file.split(/[\\/]/).pop() ?? '').slice(0, 120)}`;
  }
}

export type SaveResult = { saved: true; change: Change; version: number; warnings: Problem[] } | { saved: false; clashes: Clash[]; problems: Problem[] };

async function commit(
  context: Context,
  actor: Actor,
  familyId: string,
  plan: (family: Family) => { ops: Op[]; clashes: Clash[] },
  details: { id: string; summary: string; undoes?: string }
): Promise<SaveResult> {
  const { db } = context;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { family, version } = await loadFamily(db, familyId);
    const [known] = await db.select().from(schema.change).where(and(eq(schema.change.familyId, familyId), eq(schema.change.id, details.id)));
    if (known) return { saved: true, change: changeOf(known), version, warnings: [] };
    const { ops, clashes } = plan(family);
    if (clashes.length) return { saved: false, clashes, problems: [] };
    if (!ops.length) return { saved: true, change: { id: details.id, at: context.now.getTime(), by: actor.id, byName: actor.name, summary: details.summary, ops }, version, warnings: [] };
    const found = newProblems(family, ops);
    const impossible = found.filter((problem) => problem.level === 'impossible');
    if (impossible.length) return { saved: false, clashes: [], problems: impossible };
    const after = applyOps(family, ops);
    checkLimits(after);
    const row = { id: details.id, familyId, number: version + 1, userId: actor.id, byName: actor.name, summary: details.summary.slice(0, 300), ops, undoes: details.undoes ?? '', undone: false, createdAt: context.now };
    const statements = [
      // The number is unique per family. If someone saved first, this fails,
      // nothing is written, and the change is checked again against theirs.
      sql`INSERT INTO ${schema.change} (id, family_id, number, user_id, by_name, summary, ops, undoes, undone, created_at) VALUES (${row.id}, ${familyId}, ${row.number}, ${actor.id}, ${row.byName}, ${row.summary}, ${JSON.stringify(ops)}, ${row.undoes}, 0, ${Math.floor(context.now.getTime() / 1000)})`,
      sql`UPDATE ${schema.family} SET version = ${row.number} WHERE id = ${familyId} AND version = ${version}`,
      ...statementsFor(familyId, after, ops),
      ...(details.undoes ? [sql`UPDATE ${schema.change} SET undone = 1 WHERE family_id = ${familyId} AND id = ${details.undoes}`] : [])
    ];
    try {
      await writeAll(db, statements);
      return { saved: true, change: changeOf(row), version: row.number, warnings: found };
    } catch (error) {
      if (!isTaken(error)) throw error;
    }
  }
  throw new AppError('Several people are saving at once. Try again in a moment.', 'busy');
}
function isTaken(error: unknown): boolean {
  const text = `${String(error)} ${String((error as { cause?: unknown })?.cause ?? '')}`;
  return /UNIQUE constraint failed: change/i.test(text);
}
function changeOf(row: typeof schema.change.$inferSelect): Change {
  return { id: row.id, at: row.createdAt.getTime(), by: row.userId ?? '', byName: row.byName, summary: row.summary, ops: row.ops, ...(row.undoes ? { undoes: row.undoes } : {}), undone: row.undone };
}

export async function listFamilies(context: Context, actor: Actor | null) {
  if (!actor) throw new AppError('Sign in to continue.', 'signed-out');
  const rows = await context.db
    .select({ id: schema.family.id, name: schema.family.name, role: schema.member.role, version: schema.family.version })
    .from(schema.member)
    .innerJoin(schema.family, eq(schema.family.id, schema.member.familyId))
    .where(eq(schema.member.userId, actor.id))
    .orderBy(desc(schema.family.createdAt));
  const counts = await Promise.all(
    rows.map((row) => context.db.select({ people: count() }).from(schema.person).where(eq(schema.person.familyId, row.id)))
  );
  return rows.map((row, i) => ({ ...row, people: counts[i]![0]?.people ?? 0 }));
}

/** Saves a family that was started in the browser. Safe to call twice. */
export async function createFamily(context: Context, actor: Actor | null, input: { id: string; name: string; ops: unknown; personId?: string }) {
  if (!actor) throw new AppError('Sign in to continue.', 'signed-out');
  const { db } = context;
  if (typeof input.id !== 'string' || !/^[a-z0-9]{12,40}$/.test(input.id)) throw new AppError('This family could not be read.');
  const [existing] = await db.select({ role: schema.member.role }).from(schema.member).where(and(eq(schema.member.familyId, input.id), eq(schema.member.userId, actor.id)));
  if (existing) return { id: input.id };
  const [taken] = await db.select({ id: schema.family.id }).from(schema.family).where(eq(schema.family.id, input.id));
  if (taken) throw new AppError('This family is already kept by someone else.', 'not-allowed');
  const mine = await db.select({ id: schema.family.id }).from(schema.family).where(eq(schema.family.createdBy, actor.id));
  if (mine.length >= config.limits.families) throw new AppError(`1 account can keep ${config.limits.families} families.`, 'limit');
  const ops = cleanOps(input.ops, 60_000);
  checkFiles(input.id, ops);
  const { fits, clashes } = checkOps(emptyFamily(input.id, ''), ops);
  if (clashes.length) throw new AppError('This family could not be read.');
  const family = applyOps(emptyFamily(input.id, ''), fits);
  checkLimits(family);
  const problems = newProblems(emptyFamily(input.id, ''), fits).filter((problem) => problem.level === 'impossible');
  if (problems.length) throw new AppError(problems[0]!.text);
  const name = cleanText(String(input.name ?? '')).slice(0, 80) || 'Our family';
  const time = Math.floor(context.now.getTime() / 1000);
  const people = family.person.length;
  await writeAll(db, [
    sql`INSERT INTO ${schema.family} (id, name, created_by, created_at, version) VALUES (${input.id}, ${name}, ${actor.id}, ${time}, 1)`,
    sql`INSERT INTO ${schema.member} (family_id, user_id, role, person_id, created_at) VALUES (${input.id}, ${actor.id}, 'keeper', ${cleanText(input.personId ?? '').slice(0, 40)}, ${time})`,
    sql`INSERT INTO ${schema.change} (id, family_id, number, user_id, by_name, summary, ops, undoes, undone, created_at) VALUES (${newId()}, ${input.id}, 1, ${actor.id}, ${actor.name}, ${`Started the river with ${people} ${people === 1 ? 'person' : 'people'}`}, '[]', '', 0, ${time})`,
    ...statementsFor(input.id, family, fits)
  ]);
  return { id: input.id };
}

export async function getFamily(context: Context, actor: Actor | null, familyId: string) {
  const role = await requireRole(context.db, actor, familyId, 'reader');
  const { family, version } = await loadFamily(context.db, familyId);
  const [row] = await context.db.select({ personId: schema.member.personId }).from(schema.member).where(and(eq(schema.member.familyId, familyId), eq(schema.member.userId, actor!.id)));
  const view = role === 'reader' ? redactLiving(family) : family;
  const me = view.person.some((person) => person.id === row?.personId) ? row!.personId : '';
  return { family: view, version, role, me };
}
export async function getVersion(context: Context, actor: Actor | null, familyId: string) {
  await requireRole(context.db, actor, familyId, 'reader');
  const [row] = await context.db.select({ version: schema.family.version }).from(schema.family).where(eq(schema.family.id, familyId));
  return { version: row?.version ?? 0 };
}

export async function saveChange(context: Context, actor: Actor | null, familyId: string, input: { id: string; summary: string; ops: unknown }): Promise<SaveResult> {
  const role = await requireRole(context.db, actor, familyId, 'relative');
  if (typeof input.id !== 'string' || !/^[a-z0-9]{8,40}$/.test(input.id)) throw new AppError('This change could not be read.');
  let ops: Op[];
  try {
    ops = cleanOps(input.ops);
  } catch (error) {
    throw new AppError((error as Error).message);
  }
  checkFiles(familyId, ops);
  if (JSON.stringify(ops).length > 1_500_000) throw new AppError('That change is too big to save at once.', 'limit');
  if (role !== 'keeper' && ops.some((op) => op.table === 'person' && op.set?.shown === true && op.was?.shown !== true)) {
    throw new AppError('Only the keeper can show a living person on shared links.', 'not-allowed');
  }
  return commit(context, actor!, familyId, (family) => {
    const { fits, clashes } = checkOps(family, ops);
    return { ops: fits, clashes };
  }, { id: input.id, summary: cleanText(String(input.summary ?? '')) || 'Changed the river' });
}

export async function undoChange(context: Context, actor: Actor | null, familyId: string, input: { id: string; changeId: string; rest?: boolean }): Promise<SaveResult> {
  const role = await requireRole(context.db, actor, familyId, 'relative');
  const [row] = await context.db.select().from(schema.change).where(and(eq(schema.change.familyId, familyId), eq(schema.change.id, String(input.changeId))));
  if (!row) throw new AppError('That change isn\'t in the history.', 'not-found');
  if (row.undone) throw new AppError('That change was already undone.');
  if (!row.ops.length) throw new AppError('This is where the river starts, so there is nothing before it.');
  if (role !== 'keeper' && row.ops.some((op) => op.table === 'person' && op.was?.shown === true && op.set?.shown === false)) {
    throw new AppError('Only the keeper can show a living person on shared links.', 'not-allowed');
  }
  return commit(context, actor!, familyId, (family) => {
    const { fits, clashes } = undoOps(family, row);
    return { ops: fits, clashes: input.rest ? [] : clashes };
  }, { id: String(input.id), summary: `Undid: ${row.summary.replace(/^Undid: /, '')}`, undoes: row.id });
}

export async function listChanges(context: Context, actor: Actor | null, familyId: string, before = Infinity) {
  await requireRole(context.db, actor, familyId, 'relative');
  const rows = await context.db
    .select()
    .from(schema.change)
    .where(and(eq(schema.change.familyId, familyId), Number.isFinite(before) ? sql`${schema.change.number} < ${before}` : undefined))
    .orderBy(desc(schema.change.number))
    .limit(50);
  return { changes: rows.map((row) => ({ ...changeOf(row), number: row.number })) };
}

/** Who put a person on the river. Nobody is named for people who were there from the start. */
export async function getAdder(context: Context, actor: Actor | null, familyId: string, personId: string) {
  await requireRole(context.db, actor, familyId, 'relative');
  const [row] = await context.db
    .select({ by: schema.change.userId, byName: schema.change.byName, at: schema.change.createdAt })
    .from(schema.change)
    .where(
      and(
        eq(schema.change.familyId, familyId),
        sql`EXISTS (SELECT 1 FROM json_each(${schema.change.ops}) WHERE json_extract(value, '$.table') = 'person' AND json_extract(value, '$.id') = ${String(personId)} AND json_extract(value, '$.was') IS NULL)`
      )
    )
    .orderBy(schema.change.number)
    .limit(1);
  return { adder: row ? { by: row.by ?? '', byName: row.byName, at: row.at.getTime() } : null };
}

export async function renameFamily(context: Context, actor: Actor | null, familyId: string, name: string) {
  await requireRole(context.db, actor, familyId, 'keeper');
  const clean = cleanText(String(name)).slice(0, 80);
  if (!clean) throw new AppError('Give the family a name.');
  await context.db.update(schema.family).set({ name: clean }).where(eq(schema.family.id, familyId));
  return { name: clean };
}

export async function deleteFamily(context: Context, actor: Actor | null, familyId: string) {
  await requireRole(context.db, actor, familyId, 'keeper');
  let cursor: string | undefined;
  do {
    const page = await context.storage.list({ prefix: `families/${familyId}/`, cursor });
    if (page.objects.length) await context.storage.delete(page.objects.map((item) => item.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  await writeAll(context.db, [
    ...TABLES.map((name) => sql`DELETE FROM ${TABLE[name]} WHERE family_id = ${familyId}`),
    ...[schema.answer, schema.ask, schema.invitation, schema.change, schema.member].map((table) => sql`DELETE FROM ${table} WHERE family_id = ${familyId}`),
    sql`DELETE FROM ${schema.family} WHERE id = ${familyId}`
  ]);
  return { deleted: true };
}

export async function setMe(context: Context, actor: Actor | null, familyId: string, personId: string) {
  await requireRole(context.db, actor, familyId, 'reader');
  await context.db.update(schema.member).set({ personId: cleanText(String(personId)).slice(0, 40) }).where(and(eq(schema.member.familyId, familyId), eq(schema.member.userId, actor!.id)));
  return { personId };
}

export async function setReaderLink(context: Context, actor: Actor | null, familyId: string, on: boolean) {
  await requireRole(context.db, actor, familyId, 'keeper');
  // Turning it off forgets the token, so an old link can never come back.
  const token = on ? randomToken() : null;
  await context.db.update(schema.family).set({ readerToken: token, readerSince: on ? context.now : null }).where(eq(schema.family.id, familyId));
  return { token };
}

async function familyByToken(db: Database, token: unknown): Promise<string> {
  const gone = () => new AppError('This link was turned off, or it was never complete. Ask the person who sent it for a new one.', 'not-found');
  if (!config.features.readerLinks || !isToken(token)) throw gone();
  const [row] = await db.select({ id: schema.family.id }).from(schema.family).where(eq(schema.family.readerToken, token));
  if (!row) throw gone();
  return row.id;
}

/** What a reader link shows. Living people are taken out here, on the server. */
export async function getReaderView(context: Context, token: unknown) {
  const { family, version } = await loadFamily(context.db, await familyByToken(context.db, token));
  // The family's own ID would help nobody and could be tried elsewhere.
  return { family: { ...redactLiving(family), id: 'reader' }, version };
}
/** Asked every few seconds by an open page, so it closes soon after the link does. */
export async function getReaderVersion(context: Context, token: unknown) {
  const id = await familyByToken(context.db, token);
  const [row] = await context.db.select({ version: schema.family.version }).from(schema.family).where(eq(schema.family.id, id));
  return { version: row?.version ?? 0 };
}
export async function readerFamily(context: Context, token: unknown) {
  const id = await familyByToken(context.db, token);
  return { id, family: redactLiving((await loadFamily(context.db, id)).family) };
}
