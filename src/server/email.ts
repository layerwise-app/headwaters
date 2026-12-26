import { sql } from 'drizzle-orm';
import { config } from '~/config';
import * as schema from '~/db/schema';
import { newId } from '~/domain/types';
import type { Context, Database } from './context';
import { hashToken } from './context';

export type SendState = { sent: boolean; reason: string };
type Message = { subject: string; html: string; text: string };

const DAILY = `Headwaters sends ${config.limits.emailsPerDay} emails a day, and today's are used up. Copy the link and send it yourself.`;

/** Takes 1 of today's emails, or returns false. Counted in a single statement. */
export async function takeEmail(db: Database, now: Date, kind: string, to: string): Promise<boolean> {
  const day = now.toISOString().slice(0, 10);
  const hash = await hashToken(to.toLowerCase());
  const { emailsPerDay, emailsPerPersonPerDay } = config.limits;
  const rows = await db.all<{ id: string }>(
    sql`INSERT INTO ${schema.emailLog} (id, day, kind, to_hash, created_at) SELECT ${newId()}, ${day}, ${kind}, ${hash}, ${Math.floor(now.getTime() / 1000)} WHERE (SELECT count(*) FROM ${schema.emailLog} WHERE day = ${day}) < ${emailsPerDay} AND (SELECT count(*) FROM ${schema.emailLog} WHERE day = ${day} AND to_hash = ${hash}) < ${emailsPerPersonPerDay} RETURNING id`
  );
  return rows.length === 1;
}

/** Never throws: what the person did is already saved. */
export async function sendCounted(context: Context, kind: string, to: string, message: Message): Promise<SendState> {
  try {
    if (!(await takeEmail(context.db, context.now, kind, to))) return { sent: false, reason: DAILY };
    const { error } = await context.email.send({ to, ...message });
    if (!error) return { sent: true, reason: '' };
    console.warn(`[email] ${kind}: ${error.code} ${error.message}`);
    const reasons: Partial<Record<typeof error.code, string>> = {
      unsubscribed: 'This person asked not to get email from Headwaters. Send the link yourself.',
      suppressed: 'Email to this address came back before. Check the address, or send the link yourself.',
      daily_limit_reached: DAILY,
      team_daily_limit_reached: DAILY,
      recipient_limit_reached: 'This person already got several emails today. Send the link yourself.',
      not_published: 'Email starts working once this site is published. Copy the link for now.'
    };
    return { sent: false, reason: reasons[error.code] ?? 'The email could not be sent. Copy the link and send it yourself.' };
  } catch (error) {
    console.warn(`[email] ${kind}: ${String(error)}`);
    return { sent: false, reason: 'The email could not be sent. Copy the link and send it yourself.' };
  }
}

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
/** 1 line, so a name can't add a header or a second subject. */
const line = (value: string) => value.replace(/\s+/g, ' ').trim();

function letter(parts: { heading: string; paragraphs: string[]; button: string; link: string; small: string }): string {
  const { colors } = config;
  const bands = colors.regions.map((color) => `<td height="10" style="background:${color};border:1px solid ${colors.ink};font-size:0;line-height:0">&nbsp;</td>`).join('');
  const text = (value: string) => `<p style="margin:0 0 16px;font:400 16px/1.55 'Libre Franklin','Helvetica Neue',Arial,sans-serif;color:${colors.ink}">${value}</p>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(parts.heading)}</title></head><body style="margin:0;padding:0;background:${colors.paper}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px"><tr><td style="padding-bottom:22px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${bands}</tr></table></td></tr><tr><td><h1 style="margin:0 0 18px;font:400 28px/1.2 'Old Standard TT','Times New Roman',serif;color:${colors.ink}">${escape(parts.heading)}</h1>${parts.paragraphs.map((value) => text(escape(value))).join('')}<p style="margin:24px 0"><a href="${escape(parts.link)}" style="display:inline-block;padding:13px 20px;background:${colors.ink};color:#ffffff;font:600 15px/1 'Libre Franklin','Helvetica Neue',Arial,sans-serif;text-decoration:none">${escape(parts.button)}</a></p><p style="margin:0 0 8px;font:400 13px/1.5 'Libre Franklin','Helvetica Neue',Arial,sans-serif;color:#4c5552">${escape(parts.small)}</p><p style="margin:0;font:400 13px/1.5 'Libre Franklin','Helvetica Neue',Arial,sans-serif;color:#4c5552;word-break:break-all">${escape(parts.link)}</p></td></tr></table></td></tr></table></body></html>`;
}

export const dateWords = (date: Date) => date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

export function invitationEmail(input: { from: string; family: string; name: string; role: 'relative' | 'reader'; link: string; expiresAt: Date }): Message {
  const from = line(input.from);
  const hello = input.name ? `Hello ${line(input.name)},` : 'Hello,';
  const can = input.role === 'relative' ? 'You can add people, dates, photos, and stories, and fix what we got wrong.' : 'You can follow the river and read the stories.';
  const paragraphs = [hello, `${from} is drawing "${line(input.family)}" as a river, where every person is a stream, and wants you in it.`, can];
  const small = `This link works once and until ${dateWords(input.expiresAt)}. If you don't know ${from}, you can ignore this email.`;
  return {
    subject: `${from} invited you to ${line(input.family)}`.slice(0, 200),
    html: letter({ heading: 'You belong on this river', paragraphs, button: 'Open the invitation', link: input.link, small }),
    text: [...paragraphs, `Open the invitation: ${input.link}`, small].join('\n\n')
  };
}

export function askEmail(input: { from: string; name: string; greeting: string; count: number; link: string }): Message {
  const from = line(input.from);
  const paragraphs = [`Hello ${line(input.name)},`, ...(input.greeting ? input.greeting.split(/\n+/) : []), `${from} has ${input.count} questions about the family that you may be the only one to know. A few words are enough, and you don't need an account.`];
  const small = `Your answers go to ${from}, who reads them before anyone else does. If you don't know ${from}, you can ignore this email.`;
  return {
    subject: `${from} has ${input.count} questions for you about the family`.slice(0, 200),
    html: letter({ heading: `${input.count} questions only you can answer`, paragraphs, button: 'See the questions', link: input.link, small }),
    text: [...paragraphs, `See the questions: ${input.link}`, small].join('\n\n')
  };
}
