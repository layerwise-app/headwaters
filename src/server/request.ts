import { env } from 'cloudflare:workers';
import { getRequestHeaders, getRequestUrl } from '@tanstack/react-start/server';
import { db } from '~/db';
import { auth } from '~/lib/auth';
import { site } from '~/lib/site';
import { AppError, type Actor, type Context } from './context';

export function requestContext(): Context {
  return {
    db,
    email: env.EMAIL,
    storage: env.STORAGE as unknown as Context['storage'],
    origin: site.url ? new URL(site.url).origin : getRequestUrl().origin,
    now: new Date()
  };
}

export async function requestActor(): Promise<Actor | null> {
  const session = await auth.api.getSession({ headers: getRequestHeaders() });
  if (!session) return null;
  const { id, name, email, emailVerified } = session.user;
  return { id, name, email, emailVerified };
}

export type Reply<T> = { ok: true; data: T } | { ok: false; message: string; code: AppError['code'] | 'broken' };

/** Runs a service and turns its errors into words. Details stay in the log. */
export async function reply<T>(run: (context: Context, actor: Actor | null) => Promise<T>): Promise<Reply<T>> {
  try {
    return { ok: true, data: await run(requestContext(), await requestActor()) };
  } catch (error) {
    if (error instanceof AppError) return { ok: false, message: error.message, code: error.code };
    console.error(error);
    return { ok: false, message: 'Something went wrong on our side. Nothing was changed. Try again.', code: 'broken' };
  }
}
