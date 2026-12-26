import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { config } from '~/config';
import * as schema from '~/db/schema';
import { cleanText } from '~/domain/clean';
import { addOp } from '~/domain/changes';
import { blank, newId, type Role } from '~/domain/types';
import { AppError, hashToken, isToken, randomToken, type Actor, type Context } from './context';
import { loadFamily, requireRole, saveChange } from './families';
import { askEmail, invitationEmail, sendCounted, type SendState } from './email';

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
function cleanEmail(value: unknown): string {
  const email = String(value ?? '').trim().toLowerCase();
  if (!email) return '';
  if (!EMAIL.test(email) || email.length > 254) throw new AppError('That email address looks incomplete.');
  return email;
}

export async function listMembers(context: Context, actor: Actor | null, familyId: string) {
  const role = await requireRole(context.db, actor, familyId, 'relative');
  const { db } = context;
  const members = await db
    .select({ userId: schema.member.userId, role: schema.member.role, personId: schema.member.personId, name: schema.user.name, email: schema.user.email })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(eq(schema.member.familyId, familyId))
    .orderBy(schema.member.createdAt);
  const keeper = role === 'keeper';
  const invitations = keeper
    ? await db
        .select({ id: schema.invitation.id, name: schema.invitation.name, email: schema.invitation.email, role: schema.invitation.role, expiresAt: schema.invitation.expiresAt, usedAt: schema.invitation.usedAt })
        .from(schema.invitation)
        .where(and(eq(schema.invitation.familyId, familyId), isNull(schema.invitation.cancelledAt), isNull(schema.invitation.usedAt), gt(schema.invitation.expiresAt, context.now)))
        .orderBy(desc(schema.invitation.createdAt))
    : [];
  const [link] = keeper ? await db.select({ token: schema.family.readerToken }).from(schema.family).where(eq(schema.family.id, familyId)) : [];
  return {
    members: members.map((row) => ({ ...row, email: keeper || row.userId === actor!.id ? row.email : '' })),
    invitations: invitations.map((row) => ({ ...row, expiresAt: row.expiresAt.getTime(), usedAt: null })),
    readerToken: link?.token ?? ''
  };
}

export async function setRole(context: Context, actor: Actor | null, familyId: string, userId: string, role: Role | 'remove') {
  // Anyone can leave. Everything else is up to the keeper.
  const mine = await requireRole(context.db, actor, familyId, role === 'remove' && userId === actor?.id ? 'reader' : 'keeper');
  if (!['keeper', 'relative', 'reader', 'remove'].includes(role)) throw new AppError('Choose a role from the list.');
  const { db } = context;
  const rows = await db.select({ userId: schema.member.userId, role: schema.member.role }).from(schema.member).where(eq(schema.member.familyId, familyId));
  const target = rows.find((row) => row.userId === userId);
  if (!target) throw new AppError('That person isn\'t in this family any more.', 'not-found');
  const keepers = rows.filter((row) => row.role === 'keeper');
  if (target.role === 'keeper' && role !== 'keeper' && keepers.length === 1) {
    throw new AppError(mine === 'keeper' && userId === actor!.id ? 'A family needs a keeper. Make someone else keeper first.' : 'A family needs at least 1 keeper.');
  }
  const where = and(eq(schema.member.familyId, familyId), eq(schema.member.userId, userId));
  if (role === 'remove') await db.delete(schema.member).where(where);
  else await db.update(schema.member).set({ role }).where(where);
  return { role };
}

export async function createInvitation(context: Context, actor: Actor | null, familyId: string, input: { role: string; name?: string; email?: string }) {
  await requireRole(context.db, actor, familyId, 'keeper');
  if (input.role !== 'relative' && input.role !== 'reader') throw new AppError('Choose relative or reader.');
  const email = cleanEmail(input.email);
  const name = cleanText(String(input.name ?? '')).slice(0, 80);
  const token = randomToken();
  const id = newId();
  const expiresAt = new Date(context.now.getTime() + config.limits.invitationDays * 86_400_000);
  await context.db.insert(schema.invitation).values({ id, familyId, tokenHash: await hashToken(token), role: input.role, name, email, createdBy: actor!.id, createdAt: context.now, expiresAt });
  const link = `${context.origin}/join/${token}`;
  let sent: SendState = { sent: false, reason: '' };
  if (email) {
    const [row] = await context.db.select({ name: schema.family.name }).from(schema.family).where(eq(schema.family.id, familyId));
    sent = !actor!.emailVerified
      ? { sent: false, reason: 'Confirm your own email address first, then Headwaters can send email for you.' }
      : await sendCounted(context, 'invitation', email, invitationEmail({ from: actor!.name, family: row!.name, name, role: input.role, link, expiresAt }));
  }
  return { id, link, expiresAt: expiresAt.getTime(), email, ...sent };
}

export async function cancelInvitation(context: Context, actor: Actor | null, familyId: string, id: string) {
  await requireRole(context.db, actor, familyId, 'keeper');
  await context.db.update(schema.invitation).set({ cancelledAt: context.now }).where(and(eq(schema.invitation.familyId, familyId), eq(schema.invitation.id, id), isNull(schema.invitation.usedAt)));
  return { cancelled: true };
}

async function findInvitation(context: Context, token: unknown) {
  if (!isToken(token)) return null;
  const [row] = await context.db
    .select({ id: schema.invitation.id, familyId: schema.invitation.familyId, role: schema.invitation.role, expiresAt: schema.invitation.expiresAt, usedAt: schema.invitation.usedAt, usedBy: schema.invitation.usedBy, cancelledAt: schema.invitation.cancelledAt, family: schema.family.name, from: schema.user.name })
    .from(schema.invitation)
    .innerJoin(schema.family, eq(schema.family.id, schema.invitation.familyId))
    .innerJoin(schema.user, eq(schema.user.id, schema.invitation.createdBy))
    .where(eq(schema.invitation.tokenHash, await hashToken(token)));
  return row ?? null;
}
export type InvitationState = 'open' | 'used' | 'expired' | 'missing' | 'joined';

/** What the invitation page says. A closed invitation names nobody. */
export async function getInvitation(context: Context, actor: Actor | null, token: unknown) {
  const row = await findInvitation(context, token);
  const closed = (state: InvitationState, familyId = '') => ({ state, family: '', from: '', role: 'reader' as const, familyId });
  if (!row || row.cancelledAt) return closed('missing');
  if (row.usedAt) {
    if (!actor || row.usedBy !== actor.id) return closed('used');
    // Someone who was removed since is not in any more.
    const [still] = await context.db.select({ role: schema.member.role }).from(schema.member).where(and(eq(schema.member.familyId, row.familyId), eq(schema.member.userId, actor.id)));
    return still ? closed('joined', row.familyId) : closed('used');
  }
  if (row.expiresAt <= context.now) return closed('expired');
  return { state: 'open' as const, family: row.family, from: row.from, role: row.role, familyId: '' };
}

export async function acceptInvitation(context: Context, actor: Actor | null, token: unknown) {
  if (!actor) throw new AppError('Sign in to continue.', 'signed-out');
  const row = await findInvitation(context, token);
  if (!row || row.cancelledAt) throw new AppError('This invitation was cancelled, or its link isn\'t complete.', 'not-found');
  const [already] = await context.db.select({ role: schema.member.role }).from(schema.member).where(and(eq(schema.member.familyId, row.familyId), eq(schema.member.userId, actor.id)));
  if (already) return { familyId: row.familyId, role: already.role };
  if (row.usedAt) throw new AppError('This invitation was already used. Each one works once.', 'not-found');
  if (row.expiresAt <= context.now) throw new AppError(`This invitation expired. They last ${config.limits.invitationDays} days.`, 'not-found');
  // The condition makes sure only 1 person gets in, even at the same moment.
  const claimed = await context.db
    .update(schema.invitation)
    .set({ usedAt: context.now, usedBy: actor.id })
    .where(and(eq(schema.invitation.id, row.id), isNull(schema.invitation.usedAt), isNull(schema.invitation.cancelledAt), gt(schema.invitation.expiresAt, context.now)))
    .returning({ id: schema.invitation.id });
  if (!claimed.length) throw new AppError('This invitation was already used. Each one works once.', 'not-found');
  await context.db.insert(schema.member).values({ familyId: row.familyId, userId: actor.id, role: row.role, createdAt: context.now }).onConflictDoNothing();
  return { familyId: row.familyId, role: row.role };
}

export async function createAsk(context: Context, actor: Actor | null, familyId: string, input: { name: string; email?: string; greeting?: string; questions: { text: string; personId?: string; photoId?: string }[] }) {
  await requireRole(context.db, actor, familyId, 'relative');
  if (!config.features.ask) throw new AppError('Asking is switched off.', 'not-allowed');
  const { min, max } = config.limits.askQuestions;
  const name = cleanText(String(input.name ?? '')).slice(0, 80);
  if (!name) throw new AppError('Write the name of the relative you are asking.');
  const { family } = await loadFamily(context.db, familyId);
  const questions = (Array.isArray(input.questions) ? input.questions : [])
    .map((question) => ({
      id: newId(8),
      text: cleanText(String(question?.text ?? '')).slice(0, 300),
      personId: family.person.some((person) => person.id === question?.personId) ? question.personId! : '',
      photoId: family.photo.some((photo) => photo.id === question?.photoId) ? question.photoId! : ''
    }))
    .filter((question) => question.text);
  if (questions.length < min || questions.length > max) throw new AppError(`Ask ${min} to ${max} questions.`);
  const email = cleanEmail(input.email);
  const token = randomToken();
  const id = newId();
  const greeting = cleanText(String(input.greeting ?? '')).slice(0, 600);
  await context.db.insert(schema.ask).values({ id, familyId, token, name, email, greeting, questions, createdBy: actor!.id, fromName: actor!.name, createdAt: context.now });
  const link = `${context.origin}/ask/${token}`;
  let sent: SendState = { sent: false, reason: '' };
  if (email) {
    sent = !actor!.emailVerified
      ? { sent: false, reason: 'Confirm your own email address first, then Headwaters can send email for you.' }
      : await sendCounted(context, 'ask', email, askEmail({ from: actor!.name, name, greeting, count: questions.length, link }));
  }
  return { id, link, email, ...sent };
}

export async function listAsks(context: Context, actor: Actor | null, familyId: string) {
  await requireRole(context.db, actor, familyId, 'relative');
  const asks = await context.db.select().from(schema.ask).where(eq(schema.ask.familyId, familyId)).orderBy(desc(schema.ask.createdAt)).limit(60);
  const answers = await context.db.select().from(schema.answer).where(eq(schema.answer.familyId, familyId)).orderBy(schema.answer.createdAt);
  return asks.map((row) => ({
    id: row.id,
    name: row.name,
    link: row.closedAt ? '' : `${context.origin}/ask/${row.token}`,
    closed: Boolean(row.closedAt),
    at: row.createdAt.getTime(),
    from: row.fromName,
    questions: row.questions,
    answers: answers.filter((answer) => answer.askId === row.id).map((answer) => ({ id: answer.id, questionId: answer.questionId, text: answer.text, status: answer.status, at: answer.createdAt.getTime() }))
  }));
}

export async function closeAsk(context: Context, actor: Actor | null, familyId: string, id: string) {
  await requireRole(context.db, actor, familyId, 'relative');
  await context.db.update(schema.ask).set({ closedAt: context.now }).where(and(eq(schema.ask.familyId, familyId), eq(schema.ask.id, id)));
  return { closed: true };
}

export async function findAsk(context: Context, token: unknown) {
  if (!config.features.ask || !isToken(token)) return null;
  const [row] = await context.db.select().from(schema.ask).where(eq(schema.ask.token, token));
  return row && !row.closedAt ? row : null;
}

/** The page a relative opens. It carries the questions and nothing else. */
export async function getAskPage(context: Context, token: unknown) {
  const row = await findAsk(context, token);
  if (!row) throw new AppError('These questions were closed, or the link isn\'t complete.', 'not-found');
  const { family } = await loadFamily(context.db, row.familyId);
  const photos = new Map(family.photo.map((photo) => [photo.id, photo]));
  return {
    name: row.name,
    from: row.fromName,
    greeting: row.greeting,
    questions: row.questions.map((question) => {
      const photo = photos.get(question.photoId);
      return {
        id: question.id,
        text: question.text,
        photo: photo && !photo.file.startsWith('missing:') ? { id: photo.id, width: photo.width, height: photo.height, alt: photo.alt || 'A family photo' } : null,
        // Where to look: marks without names, so nobody else is given away.
        marks: photo ? family.mark.filter((mark) => mark.photoId === photo.id && !mark.personId).map((mark) => ({ x: mark.x, y: mark.y })) : []
      };
    })
  };
}

export async function sendAnswers(context: Context, token: unknown, input: { answers: { questionId: string; text: string }[] }) {
  const row = await findAsk(context, token);
  if (!row) throw new AppError('These questions were closed, or the link isn\'t complete.', 'not-found');
  const known = new Set(row.questions.map((question) => question.id));
  const answers = (Array.isArray(input.answers) ? input.answers : [])
    .map((answer) => ({ questionId: String(answer?.questionId ?? ''), text: cleanText(String(answer?.text ?? '')).slice(0, 8000) }))
    .filter((answer) => answer.text && known.has(answer.questionId));
  if (!answers.length) throw new AppError('Write at least 1 answer. A few words are enough.');
  const values = answers.map((answer) => ({ ...answer, id: newId() }));
  const time = Math.floor(context.now.getTime() / 1000);
  // Counted inside the insert, so a script can't slip past the limit.
  for (const answer of values) {
    const saved = await context.db.all<{ id: string }>(
      sql`INSERT INTO ${schema.answer} (id, family_id, ask_id, question_id, text, status, created_at) SELECT ${answer.id}, ${row.familyId}, ${row.id}, ${answer.questionId}, ${answer.text}, 'waiting', ${time} WHERE (SELECT count(*) FROM ${schema.answer} WHERE ask_id = ${row.id}) < ${config.limits.answersPerAsk} RETURNING id`
    );
    if (!saved.length) throw new AppError('This page has all the answers it can hold. Ask for a new link.', 'limit');
  }
  return { saved: values.length };
}

/** Keeping an answer turns it into a story. Nothing is added before that. */
export async function decideAnswer(context: Context, actor: Actor | null, familyId: string, input: { id: string; keep: boolean; text?: string; title?: string }) {
  await requireRole(context.db, actor, familyId, 'relative');
  const [row] = await context.db
    .select({ id: schema.answer.id, status: schema.answer.status, text: schema.answer.text, questionId: schema.answer.questionId, createdAt: schema.answer.createdAt, teller: schema.ask.name, questions: schema.ask.questions })
    .from(schema.answer)
    .innerJoin(schema.ask, eq(schema.ask.id, schema.answer.askId))
    .where(and(eq(schema.answer.familyId, familyId), eq(schema.answer.id, String(input.id))));
  if (!row) throw new AppError('That answer isn\'t here any more.', 'not-found');
  if (row.status !== 'waiting') throw new AppError('Someone already decided about this answer.');
  let storyId = '';
  if (input.keep) {
    const question = row.questions.find((item) => item.id === row.questionId);
    const story = blank('story', { title: cleanText(input.title ?? '').slice(0, 160) || question?.text.slice(0, 160) || 'An answer', body: cleanText(input.text ?? '') || row.text, teller: row.teller, people: question?.personId ?? '' });
    // The answer's ID names the change, so a second click changes nothing.
    const result = await saveChange(context, actor, familyId, { id: `answer${row.id}`, summary: `Kept ${row.teller}'s answer as a story`, ops: [addOp('story', story)] });
    if (!result.saved) throw new AppError('This answer could not be kept. Try again.');
    storyId = (result.change.ops[0]?.id ?? story.id) as string;
  }
  await context.db.update(schema.answer).set({ status: input.keep ? 'kept' : 'declined' }).where(eq(schema.answer.id, row.id));
  return { storyId };
}

