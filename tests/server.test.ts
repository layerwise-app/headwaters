import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { migrate } from 'drizzle-orm/node-sqlite/migrator';
import { beforeEach, describe, expect, test } from 'vitest';
import { config } from '~/config';
import * as schema from '~/db/schema';
import { addOp, editOp } from '~/domain/changes';
import { exportGedcom } from '~/domain/gedcom';
import { blank, emptyFamily, newId, TABLES, type Family, type Op } from '~/domain/types';
import { sampleFamily } from '~/sample';
import type { Actor, Context, Database } from '~/server/context';
import * as families from '~/server/families';
import * as people from '~/server/people';
import { takeEmail } from '~/server/email';

let context: Context;
let outbox: { to: string; subject: string; html?: string; text?: string }[];
let emailWorks: boolean;
const actor = (id: string): Actor => ({ id, name: id[0]!.toUpperCase() + id.slice(1), email: `${id}@example.com`, emailVerified: true });
const [keeper, aunt, cousin, reader, stranger] = ['keeper', 'aunt', 'cousin', 'reader', 'stranger'].map(actor) as [Actor, Actor, Actor, Actor, Actor];
const FAMILY = 'family0123456789';
const all = (family: Family): Op[] => TABLES.flatMap((table) => (family[table] as never[]).map((row) => addOp(table, row)));
const later = (days: number) => ({ ...context, now: new Date(context.now.getTime() + days * 86_400_000) });

/** The sample, with nobody living shown and made-up people IDs kept. */
const secret: Family = { ...sampleFamily, id: FAMILY, person: sampleFamily.person.map((person) => ({ ...person, shown: false })) };

beforeEach(async () => {
  const client = new DatabaseSync(':memory:');
  client.exec('PRAGMA foreign_keys = ON');
  const db = drizzle({ client }) as unknown as Database;
  // D1 runs a batch as 1 transaction. SQLite in memory does the same here, 1 at a time.
  let queue: Promise<unknown> = Promise.resolve();
  Object.assign(db, {
    batch: (queries: PromiseLike<unknown>[]) => {
      const run = queue.then(async () => {
        client.exec('BEGIN');
        try {
          for (const query of queries) await query;
          client.exec('COMMIT');
        } catch (error) {
          client.exec('ROLLBACK');
          throw error;
        }
      });
      queue = run.catch(() => undefined);
      return run;
    }
  });
  migrate(db as never, { migrationsFolder: 'drizzle' });
  outbox = [];
  emailWorks = true;
  context = {
    db,
    origin: 'https://river.example',
    now: new Date('2026-12-26T12:00:00Z'),
    email: {
      send: async (message) => {
        if (!emailWorks) return { data: null, error: { code: 'send_failed', message: 'down' } };
        outbox.push(message);
        return { data: { id: 'x' }, error: null };
      }
    },
    storage: { put: async () => ({}), get: async () => null, delete: async () => ({}), list: async () => ({ objects: [], truncated: false }) }
  };
  for (const person of [keeper, aunt, cousin, reader, stranger]) await db.insert(schema.user).values({ id: person.id, name: person.name, email: person.email, emailVerified: true });
  await families.createFamily(context, keeper, { id: FAMILY, name: 'Varga-Bell', ops: all(secret) });
  for (const [person, role] of [[aunt, 'relative'], [cousin, 'relative'], [reader, 'reader']] as const) await db.insert(schema.member).values({ familyId: FAMILY, userId: person.id, role });
});

const nickname = (family: Family, id: string, value: string) => [editOp('person', family.person.find((person) => person.id === id)!, { nickname: value })!];
const save = (who: Actor | null, ops: unknown, summary = 'Changed') => families.saveChange(context, who, FAMILY, { id: newId(), summary, ops });

describe('signing up keeps the family', () => {
  test('every row arrives as it was in the browser', async () => {
    const { family } = await families.loadFamily(context.db, FAMILY);
    for (const table of TABLES) {
      const wanted = table === 'photo' ? secret.photo.map((photo) => ({ ...photo, file: `missing:${photo.file.split('/').pop()}` })) : secret[table];
      expect(family[table], table).toEqual(wanted);
    }
  });
  test('doing it twice, as after a lost connection, changes nothing', async () => {
    await expect(families.createFamily(context, keeper, { id: FAMILY, name: 'Again', ops: all(secret) })).resolves.toEqual({ id: FAMILY });
    expect((await families.listFamilies(context, keeper))[0]).toMatchObject({ name: 'Varga-Bell', people: 74 });
  });
  test('nobody else can claim it', async () => {
    await expect(families.createFamily(context, stranger, { id: FAMILY, name: 'Mine', ops: [] })).rejects.toThrow(/already kept/);
  });
  test('3,000 people arrive in a few statements', async () => {
    const big = emptyFamily('big', 'Big');
    for (let i = 0; i < 3000; i += 1) big.person.push(blank('person', { id: `p${i}`, given: `Person ${i}` }));
    await families.createFamily(context, keeper, { id: 'bigfamily123456', name: 'Big', ops: all(big) });
    expect((await families.loadFamily(context.db, 'bigfamily123456')).family.person).toHaveLength(3000);
  });
});

describe('roles are checked in every function', () => {
  const op = () => [addOp('person', blank('person', { given: 'New' }))];
  type Call = (who: Actor | null) => Promise<unknown>;
  const calls: [string, 'keeper' | 'relative' | 'reader', Call][] = [
    ['getFamily', 'reader', (who) => families.getFamily(context, who, FAMILY)],
    ['getVersion', 'reader', (who) => families.getVersion(context, who, FAMILY)],
    ['setMe', 'reader', (who) => families.setMe(context, who, FAMILY, 'peg-varga')],
    ['saveChange', 'relative', (who) => save(who, op())],
    ['undoChange', 'relative', async (who) => {
      const made = await save(keeper, op());
      if (!made.saved) throw new Error('setup');
      return families.undoChange(context, who, FAMILY, { id: newId(), changeId: made.change.id });
    }],
    ['listChanges', 'relative', (who) => families.listChanges(context, who, FAMILY)],
    ['getAdder', 'relative', (who) => families.getAdder(context, who, FAMILY, 'peg-varga')],
    ['listMembers', 'relative', (who) => people.listMembers(context, who, FAMILY)],
    ['createAsk', 'relative', (who) => people.createAsk(context, who, FAMILY, { name: 'Judit', questions: [{ text: 'A?' }, { text: 'B?' }, { text: 'C?' }] })],
    ['listAsks', 'relative', (who) => people.listAsks(context, who, FAMILY)],
    ['closeAsk', 'relative', (who) => people.closeAsk(context, who, FAMILY, 'x')],
    ['decideAnswer', 'relative', async (who) => {
      const made = await people.createAsk(context, keeper, FAMILY, { name: 'Judit', questions: [{ text: 'A?' }, { text: 'B?' }, { text: 'C?' }] });
      const token = made.link.split('/').pop();
      const page = await people.getAskPage(context, token);
      await people.sendAnswers(context, token, { answers: [{ questionId: page.questions[0]!.id, text: 'Yes' }] });
      const answer = (await people.listAsks(context, keeper, FAMILY)).find((item) => item.id === made.id)!.answers[0]!;
      return people.decideAnswer(context, who, FAMILY, { id: answer.id, keep: true });
    }],
    ['renameFamily', 'keeper', (who) => families.renameFamily(context, who, FAMILY, 'New name')],
    ['setReaderLink', 'keeper', (who) => families.setReaderLink(context, who, FAMILY, true)],
    ['createInvitation', 'keeper', (who) => people.createInvitation(context, who, FAMILY, { role: 'relative' })],
    ['cancelInvitation', 'keeper', (who) => people.cancelInvitation(context, who, FAMILY, 'x')],
    ['setRole', 'keeper', (who) => people.setRole(context, who, FAMILY, cousin.id, 'reader')],
    ['deleteFamily', 'keeper', (who) => families.deleteFamily(context, who, FAMILY)]
  ];
  test('the list above covers every function that takes a family', () => {
    const open = ['listFamilies', 'createFamily', 'loadFamily', 'requireRole', 'splitBySize', 'getReaderView', 'getReaderVersion', 'readerFamily', 'getInvitation', 'acceptInvitation', 'getAskPage', 'findAsk', 'sendAnswers'];
    expect([...Object.keys(families), ...Object.keys(people)].filter((name) => !open.includes(name)).sort()).toEqual(calls.map(([name]) => name).sort());
  });
  test.each(calls)('%s needs a %s', async (_name, least, call) => {
    const rank = { reader: 0, relative: 1, keeper: 2 };
    await expect(call(null)).rejects.toThrow(/Sign in/);
    await expect(call(stranger)).rejects.toThrow(/isn't shared with you/);
    if (rank[least] > 0) await expect(call(reader)).rejects.toThrow();
    if (rank[least] > 1) await expect(call(aunt)).rejects.toThrow(/keeper/);
    await expect(call(least === 'keeper' ? keeper : least === 'relative' ? aunt : reader)).resolves.toBeDefined();
  });
  test('the last keeper stays, and anyone else can leave', async () => {
    await expect(people.setRole(context, keeper, FAMILY, keeper.id, 'remove')).rejects.toThrow(/needs a keeper/);
    await people.setRole(context, aunt, FAMILY, aunt.id, 'remove');
    await expect(families.getFamily(context, aunt, FAMILY)).rejects.toThrow();
  });
  test('only the keeper can show a living person', async () => {
    const judit = secret.person.find((person) => person.id === 'judit-fekete')!;
    await expect(save(aunt, [editOp('person', judit, { shown: true })])).rejects.toThrow(/Only the keeper/);
    await expect(save(keeper, [editOp('person', judit, { shown: true })])).resolves.toMatchObject({ saved: true });
  });
});

describe('invitations', () => {
  const token = (link: string) => link.split('/').pop()!;
  test('work once', async () => {
    const { link } = await people.createInvitation(context, keeper, FAMILY, { role: 'relative', email: 'New@Example.com' });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: 'new@example.com' });
    expect(await people.getInvitation(context, null, token(link))).toMatchObject({ state: 'open', family: 'Varga-Bell', role: 'relative' });
    await expect(people.acceptInvitation(context, stranger, token(link))).resolves.toEqual({ familyId: FAMILY, role: 'relative' });
    const other = actor('other');
    await context.db.insert(schema.user).values({ id: other.id, name: other.name, email: other.email });
    await expect(people.acceptInvitation(context, other, token(link))).rejects.toThrow(/already used/);
    expect(await people.getInvitation(context, null, token(link))).toMatchObject({ state: 'used', family: '', from: '' });
    // The person who used it can't come back in with it after being removed.
    expect((await people.getInvitation(context, stranger, token(link))).state).toBe('joined');
    await people.setRole(context, keeper, FAMILY, stranger.id, 'remove');
    expect((await people.getInvitation(context, stranger, token(link))).state).toBe('used');
    await expect(people.acceptInvitation(context, stranger, token(link))).rejects.toThrow(/already used/);
  });
  test('expire after 7 days', async () => {
    const { link } = await people.createInvitation(context, keeper, FAMILY, { role: 'reader' });
    await expect(people.acceptInvitation(later(7.01), stranger, token(link))).rejects.toThrow(/expired/);
    expect((await people.getInvitation(later(7.01), null, token(link))).state).toBe('expired');
    await expect(people.acceptInvitation(later(6.99), stranger, token(link))).resolves.toMatchObject({ role: 'reader' });
  });
  test('can be cancelled, can\'t be guessed, and are stored as a hash', async () => {
    const { id, link } = await people.createInvitation(context, keeper, FAMILY, { role: 'relative' });
    expect(JSON.stringify(await context.db.select().from(schema.invitation))).not.toContain(token(link));
    await people.cancelInvitation(context, keeper, FAMILY, id);
    await expect(people.acceptInvitation(context, stranger, token(link))).rejects.toThrow(/cancelled/);
    await expect(people.acceptInvitation(context, stranger, 'short')).rejects.toThrow();
  });
  test('never make a keeper', async () => {
    await expect(people.createInvitation(context, keeper, FAMILY, { role: 'keeper' })).rejects.toThrow(/relative or reader/);
  });
});

describe('reader links', () => {
  test('have 128 random bits, and stop at once when turned off', async () => {
    const { token } = await families.setReaderLink(context, keeper, FAMILY, true);
    expect(Buffer.from(token!, 'base64url')).toHaveLength(16);
    await expect(families.getReaderView(context, token)).resolves.toBeDefined();
    await families.setReaderLink(context, keeper, FAMILY, false);
    await expect(families.getReaderView(context, token)).rejects.toThrow(/turned off/);
    await expect(families.getReaderVersion(context, token)).rejects.toThrow(/turned off/);
    await expect(families.readerFamily(context, token)).rejects.toThrow(/turned off/);
    const again = await families.setReaderLink(context, keeper, FAMILY, true);
    expect(again.token).not.toBe(token);
    await expect(families.getReaderView(context, token)).rejects.toThrow();
  });
  test('hide living people from links and from readers', async () => {
    const { token } = await families.setReaderLink(context, keeper, FAMILY, true);
    const views = [await families.getReaderView(context, token), await families.getFamily(context, reader, FAMILY), await families.readerFamily(context, token)];
    for (const view of views) {
      const text = JSON.stringify(view) + exportGedcom(view.family, '5.5.1');
      for (const name of ['Judit', 'Naomi', 'Clara', 'Hannah', 'Margaret', 'Raymond', 'Theo', 'Wren', 'Marcus', '김대현', 'peg-varga', 'Buckeye Road']) expect(text, name).not.toContain(name);
      expect(text).toContain('Jozef');
    }
    expect(JSON.stringify(views[0])).not.toContain(FAMILY);
    expect(JSON.stringify(await families.getFamily(context, aunt, FAMILY))).toContain('Naomi');
  });
});

describe('2 relatives changing the same person', () => {
  test('different things at the same moment are both kept', async () => {
    const results = await Promise.all([save(aunt, nickname(secret, 'ruth-bell', 'Ruthie')), save(cousin, [editOp('person', secret.person.find((person) => person.id === 'ruth-bell')!, { note: 'Taught 3 mayors.' })])]);
    expect(results.map((result) => result.saved)).toEqual([true, true]);
    const { family, version } = await families.loadFamily(context.db, FAMILY);
    expect(family.person.find((person) => person.id === 'ruth-bell')).toMatchObject({ nickname: 'Ruthie', note: 'Taught 3 mayors.' });
    expect(version).toBe(3);
    // Undoing one leaves the other.
    if (results[0].saved) await families.undoChange(context, cousin, FAMILY, { id: newId(), changeId: results[0].change.id });
    expect((await families.loadFamily(context.db, FAMILY)).family.person.find((person) => person.id === 'ruth-bell')).toMatchObject({ nickname: '', note: 'Taught 3 mayors.' });
  });
  test('the same thing: the second person sees both versions and decides', async () => {
    await save(aunt, nickname(secret, 'ruth-bell', 'Ruthie'));
    const second = await save(cousin, nickname(secret, 'ruth-bell', 'Miss Bell'));
    expect(second).toMatchObject({ saved: false, clashes: [{ field: 'nickname', current: 'Ruthie' }] });
    expect((await families.loadFamily(context.db, FAMILY)).family.person.find((person) => person.id === 'ruth-bell')!.nickname).toBe('Ruthie');
  });
  test('undo refuses to sweep away later work, and says who is in the way', async () => {
    const first = await save(aunt, nickname(secret, 'ruth-bell', 'Ruthie'));
    const now = (await families.loadFamily(context.db, FAMILY)).family;
    await save(cousin, nickname(now, 'ruth-bell', 'Miss Bell'));
    if (!first.saved) throw new Error('setup');
    expect(await families.undoChange(context, aunt, FAMILY, { id: newId(), changeId: first.change.id })).toMatchObject({ saved: false, clashes: [{ field: 'nickname', current: 'Miss Bell' }] });
  });
  test('history says who, when, and what was there before', async () => {
    await save(aunt, nickname(secret, 'ruth-bell', 'Ruthie'), 'Added a nickname for Ruth');
    const { changes } = await families.listChanges(context, keeper, FAMILY);
    expect(changes[0]).toMatchObject({ byName: 'Aunt', at: context.now.getTime(), summary: 'Added a nickname for Ruth', ops: [{ was: { nickname: '' }, set: { nickname: 'Ruthie' } }] });
  });
  test('the keeper sees who added a person', async () => {
    const { link } = await people.createInvitation(context, keeper, FAMILY, { role: 'relative' });
    await people.acceptInvitation(context, stranger, link.split('/').pop());
    const op = addOp('person', blank('person', { given: 'Rozsa' }));
    await save(stranger, [op], 'Added Rozsa');
    await save(aunt, [{ table: 'person', id: op.id, set: { nickname: 'Rosie' }, was: { nickname: '' } }]);
    expect(await families.getAdder(context, keeper, FAMILY, op.id)).toEqual({ adder: { by: stranger.id, byName: 'Stranger', at: context.now.getTime() } });
    expect(await families.getAdder(context, keeper, FAMILY, 'peg-varga')).toEqual({ adder: null });
    expect((await families.listChanges(context, keeper, FAMILY)).changes[1]).toMatchObject({ byName: 'Stranger', summary: 'Added Rozsa' });
  });
  test('sending the same save twice counts once', async () => {
    const input = { id: newId(), summary: 'Once', ops: nickname(secret, 'ruth-bell', 'Ruthie') };
    await families.saveChange(context, aunt, FAMILY, input);
    await families.saveChange(context, aunt, FAMILY, input);
    expect((await families.listChanges(context, aunt, FAMILY)).changes).toHaveLength(2);
  });
});

test('the server refuses a person who would be their own ancestor', async () => {
  const result = await save(aunt, [addOp('parent', blank('parent', { childId: 'janos-varga', parentId: 'clara-whitlock' }))]);
  expect(result.saved).toBe(false);
  expect(!result.saved && result.problems.map((problem) => problem.text)).toContain('János Varga can\'t be their own ancestor.');
});

test('scripts are taken out on the way in, and files can\'t point elsewhere', async () => {
  await save(aunt, [addOp('story', blank('story', { id: 'story1', title: 'Hi<script>alert(1)</script>', body: '<img src=x onerror=alert(1)>Text' })), addOp('photo', blank('photo', { id: 'photo1', file: 'families/other/secret.webp' }))]);
  const { family } = await families.loadFamily(context.db, FAMILY);
  expect(family.story.find((story) => story.id === 'story1')).toMatchObject({ title: 'Hi', body: 'Text' });
  expect(family.photo.find((photo) => photo.id === 'photo1')!.file).toBe('missing:secret.webp');
});

describe('asking a relative', () => {
  const questions = [{ text: 'Who is the woman beside Jozef?', personId: 'jozef-varga' }, { text: 'B?' }, { text: 'C?' }];
  test('needs no account, and nothing is added until someone approves', async () => {
    const { link } = await people.createAsk(context, aunt, FAMILY, { name: 'Helen', email: 'helen@example.com', greeting: 'Hi', questions });
    expect(outbox[0]!.text).toContain(link);
    const token = link.split('/').pop();
    const page = await people.getAskPage(context, token);
    expect(JSON.stringify(page)).not.toMatch(/Naomi|family0123/);
    await people.sendAnswers(context, token, { answers: [{ questionId: page.questions[0]!.id, text: 'Her name was Vilma.<script>x</script>' }, { questionId: 'made-up', text: 'No' }] });
    const before = (await families.loadFamily(context.db, FAMILY)).family.story.length;
    const [asked] = await people.listAsks(context, aunt, FAMILY);
    expect(asked!.answers).toMatchObject([{ text: 'Her name was Vilma.', status: 'waiting' }]);
    await people.decideAnswer(context, aunt, FAMILY, { id: asked!.answers[0]!.id, keep: true });
    const stories = (await families.loadFamily(context.db, FAMILY)).family.story;
    expect(stories).toHaveLength(before + 1);
    expect(stories.at(-1)).toMatchObject({ title: 'Who is the woman beside Jozef?', teller: 'Helen', people: 'jozef-varga' });
    await expect(people.decideAnswer(context, aunt, FAMILY, { id: asked!.answers[0]!.id, keep: true })).rejects.toThrow(/already decided/);
  });
  test('takes 3 to 5 questions, holds a limited number of answers, and closes', async () => {
    await expect(people.createAsk(context, aunt, FAMILY, { name: 'Helen', questions: questions.slice(0, 2) })).rejects.toThrow(/3 to 5/);
    const { id, link } = await people.createAsk(context, aunt, FAMILY, { name: 'Helen', questions });
    const token = link.split('/').pop();
    const page = await people.getAskPage(context, token);
    for (let i = 0; i < config.limits.answersPerAsk; i += 1) await people.sendAnswers(context, token, { answers: [{ questionId: page.questions[0]!.id, text: `Answer ${i}` }] });
    await expect(people.sendAnswers(context, token, { answers: [{ questionId: page.questions[0]!.id, text: 'More' }] })).rejects.toThrow(/all the answers/);
    await people.closeAsk(context, aunt, FAMILY, id);
    await expect(people.getAskPage(context, token)).rejects.toThrow(/closed/);
  });
});

describe('email', () => {
  test('stops at 60 a day in total, and starts again the next day', async () => {
    for (let i = 0; i < 60; i += 1) expect(await takeEmail(context.db, context.now, 'test', `p${i}@example.com`)).toBe(true);
    expect(await takeEmail(context.db, context.now, 'test', 'late@example.com')).toBe(false);
    expect(await takeEmail(context.db, later(1).now, 'test', 'late@example.com')).toBe(true);
  });
  test('failing never loses what was saved', async () => {
    emailWorks = false;
    const invited = await people.createInvitation(context, keeper, FAMILY, { role: 'relative', email: 'new@example.com' });
    expect(invited).toMatchObject({ sent: false, reason: expect.stringContaining('Copy the link') });
    await expect(people.acceptInvitation(context, stranger, invited.link.split('/').pop())).resolves.toBeDefined();
  });
  test('names can\'t add markup or a second line to the subject', async () => {
    const sly = { ...keeper, name: 'Eve\nBcc: all@example.com<img src=x>' };
    await people.createInvitation(context, sly, FAMILY, { role: 'relative', email: 'new@example.com' });
    expect(outbox[0]!.subject).not.toContain('\n');
    expect(outbox[0]!.html).not.toContain('<img');
  });
});

test('deleting a family leaves no rows', async () => {
  await families.deleteFamily(context, keeper, FAMILY);
  for (const table of [schema.person, schema.event, schema.change, schema.member, schema.story]) expect(await context.db.select().from(table)).toEqual([]);
});
