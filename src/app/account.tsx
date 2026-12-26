// Shared by the account pages.

import type { ReactNode } from 'react';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '~/components/ui/input-otp';

/** Only paths on this site, so a link can't send someone elsewhere after signing in. */
export function safeNext(value: unknown): string | undefined {
  return typeof value === 'string' && /^\/(?![/\\])[\w\-/$.]*$/.test(value) ? value : undefined;
}
export const nextSearch = (search: Record<string, unknown>): { next?: string } => {
  const next = safeNext(search.next);
  return next ? { next } : {};
};

export function Problem({ children }: { children: ReactNode }) {
  return children ? (
    <p role='alert' className='border-l-4 border-line pl-3 text-sm'>
      {children}
    </p>
  ) : null;
}

export function CodeField({ value, onValue }: { value: string; onValue: (value: string) => void }) {
  return (
    <div className='grid gap-1.5'>
      <label htmlFor='code' className='text-sm font-medium'>
        6-digit code
      </label>
      <InputOTP id='code' maxLength={6} value={value} onChange={onValue} autoComplete='one-time-code' inputMode='numeric'>
        <InputOTPGroup>
          {Array.from({ length: 6 }, (_, n) => (
            <InputOTPSlot key={n} index={n} className='size-11 text-lg' />
          ))}
        </InputOTPGroup>
      </InputOTP>
    </div>
  );
}

/** Better Auth's messages, in the words of this site. */
export function authMessage(error: { code?: string; message?: string; status?: number } | null, fallback: string): string {
  const known: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD: 'That email and password don\'t match. Check both and try again.',
    USER_ALREADY_EXISTS: 'There is already an account with this email. Sign in instead.',
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'There is already an account with this email. Sign in instead.',
    PASSWORD_TOO_SHORT: 'Use at least 8 characters for the password.',
    INVALID_OTP: 'That code isn\'t right. Check the newest email.',
    OTP_EXPIRED: 'That code is older than 5 minutes. Ask for a new one.',
    TOO_MANY_ATTEMPTS: 'That was the last try for this code. Ask for a new one.',
    INVALID_EMAIL: 'That email address looks incomplete.'
  };
  return known[error?.code ?? ''] ?? (error?.status === 429 && error.message ? error.message : fallback);
}
