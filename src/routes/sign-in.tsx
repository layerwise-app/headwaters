import { useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { config } from '~/config';
import { authMessage, nextSearch, Problem } from '~/app/account';
import { TextField } from '~/app/forms';
import { QuietPage } from '~/app/Frame';
import { useReady } from '~/app/motion';
import { track } from '~/lib/analytics';
import { authClient } from '~/lib/auth-client';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/sign-in')({
  validateSearch: nextSearch,
  head: () => seo({ title: `Sign in · ${config.name}`, noindex: true }),
  component: SignInPage
});

function SignInPage() {
  const { next } = Route.useSearch();
  const navigate = useNavigate();
  const ready = useReady();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  return (
    <QuietPage title='Sign in'>
      <form
        className='grid gap-5'
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setProblem('');
          const { error } = await authClient.signIn.email({ email, password }).catch(() => ({ error: { message: '' } }));
          setBusy(false);
          if (error) return setProblem(authMessage(error, 'Signing in didn\'t work. Try again in a moment.'));
          track('login_completed', { method: 'password' });
          void navigate({ to: next ?? '/dashboard' });
        }}
      >
        <TextField label='Email' type='email' autoComplete='email' required value={email} onValue={setEmail} />
        <TextField label='Password' type='password' autoComplete='current-password' required value={password} onValue={setPassword} />
        <Problem>{problem}</Problem>
        <div className='flex items-center justify-between gap-4'>
          <Button type='submit' disabled={!ready || busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
          <Link to='/forgot-password' className='link text-sm'>
            Forgot your password?
          </Link>
        </div>
      </form>
      <p className='mt-8 text-[0.9375rem]'>
        New here?{' '}
        <Link to='/sign-up' search={next ? { next } : {}} className='link'>
          Create an account
        </Link>
      </p>
    </QuietPage>
  );
}
