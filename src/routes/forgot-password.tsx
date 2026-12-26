import { useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { config } from '~/config';
import { authMessage, CodeField, Problem } from '~/app/account';
import { TextField } from '~/app/forms';
import { QuietPage } from '~/app/Frame';
import { useReady } from '~/app/motion';
import { track } from '~/lib/analytics';
import { authClient } from '~/lib/auth-client';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/forgot-password')({
  head: () => seo({ title: `Reset your password · ${config.name}`, noindex: true }),
  component: ForgotPasswordPage
});

function ForgotPasswordPage() {
  const ready = useReady();
  const [step, setStep] = useState<'email' | 'code' | 'done'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const send = async () => {
    setBusy(true);
    setProblem('');
    const { error } = await authClient.emailOtp.requestPasswordReset({ email }).catch(() => ({ error: { message: '' } }));
    setBusy(false);
    if (error) return setProblem(authMessage(error, 'The code could not be sent. Try again in a moment.'));
    setCode('');
    setStep('code');
  };
  if (step === 'done') {
    return (
      <QuietPage title='Your new password works'>
        <Button asChild>
          <Link to='/sign-in'>Sign in</Link>
        </Button>
      </QuietPage>
    );
  }
  return (
    <QuietPage title='Reset your password'>
      {step === 'email' ? (
        <form
          className='grid gap-5'
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <TextField label='Email' type='email' autoComplete='email' required value={email} onValue={setEmail} hint='We send a 6-digit code to this address.' />
          <Problem>{problem}</Problem>
          <Button type='submit' className='justify-self-start' disabled={!ready || busy}>
            {busy ? 'Sending…' : 'Send the code'}
          </Button>
        </form>
      ) : (
        <form
          className='grid gap-5'
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setProblem('');
            const { error } = await authClient.emailOtp.resetPassword({ email, otp: code, password }).catch(() => ({ error: { message: '' } }));
            setBusy(false);
            if (error) return setProblem(authMessage(error, 'The password could not be changed. Try again.'));
            track('password_reset_completed');
            setStep('done');
          }}
        >
          <p className='leading-relaxed'>If {email} has an account, a code is on its way. It works for 5 minutes.</p>
          <CodeField value={code} onValue={setCode} />
          <TextField label='New password' hint='At least 8 characters.' type='password' autoComplete='new-password' minLength={8} maxLength={128} required value={password} onValue={setPassword} />
          <Problem>{problem}</Problem>
          <div className='flex flex-wrap gap-2'>
            <Button type='submit' disabled={busy || code.length < 6}>
              {busy ? 'Changing…' : 'Change password'}
            </Button>
            <Button type='button' variant='ghost' disabled={busy} onClick={() => void send()}>
              Send a new code
            </Button>
          </div>
        </form>
      )}
      <p className='mt-8 text-[0.9375rem]'>
        <Link to='/sign-in' className='link'>
          Back to signing in
        </Link>
      </p>
    </QuietPage>
  );
}
