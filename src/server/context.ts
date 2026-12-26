import type { SQL } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import type { ProjectEmailRpc } from '~/lib/email';

export type Database = DrizzleD1Database;
export type Actor = { id: string; name: string; email: string; emailVerified: boolean };

/** What a request can reach. Tests pass their own database and outbox. */
export type Context = {
  db: Database;
  email: Pick<ProjectEmailRpc, 'send'>;
  storage: {
    put(key: string, body: ArrayBuffer, options: { contentType: string }): Promise<unknown>;
    get(key: string): Promise<{ body: ReadableStream<Uint8Array>; contentType: string } | null>;
    delete(keys: string[]): Promise<unknown>;
    list(options: { prefix: string; cursor?: string }): Promise<{ objects: { key: string }[]; cursor?: string; truncated: boolean }>;
  };
  /** The address of this site, for links in emails. */
  origin: string;
  now: Date;
};

/** An error whose words are meant for the person using the app. */
export class AppError extends Error {
  constructor(
    message: string,
    readonly code: 'signed-out' | 'not-allowed' | 'not-found' | 'invalid' | 'busy' | 'limit' = 'invalid'
  ) {
    super(message);
  }
}

/** Runs statements together: all of them or none. */
export async function writeAll(db: Database, statements: SQL[]): Promise<void> {
  const [first, ...rest] = statements.map((statement) => db.run(statement));
  if (first) await db.batch([first, ...rest]);
}

export async function hashToken(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
/** 128 random bits, in letters that are safe in a link. */
export function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{22}$/.test(value);
}
