import { useEffect, useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { config } from '~/config';
import { authMessage, CodeField, nextSearch, Problem } from '~/app/account';
import { TextField } from '~/app/forms';
import { QuietPage } from '~/app/Frame';
import { keepLocalFamily } from '~/app/keep';
import { readLocal } from '~/app/local';
import { useReady } from '~/app/motion';
import { track } from '~/lib/analytics';
import { authClient } from '~/lib/auth-client';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/sign-up')({
  validateSearch: nextSearch,
  head: () => seo({ title: `Create an account · ${config.name}`, noindex: true }),
  component: SignUpPage
});

function SignUpPage() {
  const { next } = Route.useSearch();
  const navigate = useNavigate();
  const ready = useReady();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [people, setPeople] = useState(0);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState<{ goTo: string; kept: string; mail: string } | null>(null);
  useEffect(() => {
    void readLocal().then((local) => setPeople(local?.family.person.length ?? 0));
  }, []);

  const submit = async () => {
    setProblem('');
    setBusy('Creating your account…');
    const { error } = await authClient.signUp.email({ name: name.trim(), email, password }).catch(() => ({ error: { message: '' } }));
    if (error) {
      setBusy('');
      return setProblem(authMessage(error, 'The account could not be created. Try again in a moment.'));
    }
    track('signup_completed', { method: 'password' });
    let goTo = next ?? '/dashboard';
    let kept = '';
    try {
      const result = await keepLocalFamily(setBusy);
      if (result) {
        if (!next) goTo = `/dashboard/${result.familyId}`;
        kept = result.lostPhotos ? `Your river is saved, but ${result.lostPhotos} ${result.lostPhotos === 1 ? 'photo' : 'photos'} could not be sent. They are still in this browser, and you can send them again from Your families.` : `Your river with ${people} ${people === 1 ? 'person' : 'people'} came along.`;
      }
    } catch (failure) {
      kept = `Your river is still safe in this browser. ${(failure as Error).message} You can save it from Your families.`;
    }
    setBusy('Sending a code…');
    const sent = await authClient.emailOtp.sendVerificationOtp({ email, type: 'email-verification' }).catch(() => ({ error: { message: '' } }));
    setBusy('');
    setDone({ goTo, kept, mail: sent.error ? authMessage(sent.error, 'The code could not be sent. You can ask for a new one from Your families.') : '' });
  };

  if (done) return <Confirm email={email} {...done} onDone={() => void navigate({ to: done.goTo })} />;
  return (
    <QuietPage title='Create an account'>
      <p className='mb-6 text-[0.9375rem] leading-relaxed'>{people ? `The river in this browser, with ${people} ${people === 1 ? 'person' : 'people'}, comes with you.` : 'An account saves your river, so you can share it and work on it with relatives.'}</p>
      <form
        className='grid gap-5'
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <TextField label='Your name' hint='Relatives see it next to what you add.' autoComplete='name' required maxLength={80} value={name} onValue={setName} />
        <TextField label='Email' type='email' autoComplete='email' required value={email} onValue={setEmail} />
        <TextField label='Password' hint='At least 8 characters.' type='password' autoComplete='new-password' minLength={8} maxLength={128} required value={password} onValue={setPassword} />
        <Problem>{problem}</Problem>
        <Button type='submit' className='justify-self-start' disabled={!ready || Boolean(busy)}>
          {busy || 'Create account'}
        </Button>
      </form>
      <p className='mt-8 text-[0.9375rem]'>
        Already have an account?{' '}
        <Link to='/sign-in' search={next ? { next } : {}} className='link'>
          Sign in
        </Link>
      </p>
    </QuietPage>
  );
}

function Confirm({ email, kept, mail, onDone }: { email: string; kept: string; mail: string; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  return (
    <QuietPage title={mail ? 'You have an account' : 'Confirm your email'}>
      {kept ? <p className='mb-4 leading-relaxed'>{kept}</p> : null}
      {mail ? (
        <>
          <p className='leading-relaxed'>{mail}</p>
          <Button className='mt-6' onClick={onDone}>
            Go on
          </Button>
        </>
      ) : (
        <form
          className='grid gap-5'
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            const { error } = await authClient.emailOtp.verifyEmail({ email, otp: code }).catch(() => ({ error: { message: '' } }));
            setBusy(false);
            if (error) return setProblem(authMessage(error, 'The code could not be checked. Try again.'));
            onDone();
          }}
        >
          <p className='leading-relaxed'>We sent a code to {email}. Confirming lets {config.name} email invitations for you.</p>
          <CodeField value={code} onValue={setCode} />
          <Problem>{problem}</Problem>
          <div className='flex gap-2'>
            <Button type='submit' disabled={busy || code.length < 6}>
              {busy ? 'Checking…' : 'Confirm'}
            </Button>
            <Button type='button' variant='ghost' onClick={onDone}>
              Later
            </Button>
          </div>
        </form>
      )}
    </QuietPage>
  );
}
