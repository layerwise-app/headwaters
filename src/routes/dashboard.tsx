import { useEffect, useState } from 'react';
import { createFileRoute, Link, redirect, useRouter } from '@tanstack/react-router';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { config } from '~/config';
import { authMessage, CodeField, Problem } from '~/app/account';
import { TextField } from '~/app/forms';
import { SiteFooter, Wordmark } from '~/app/Frame';
import { keepLocalFamily } from '~/app/keep';
import { readLocal } from '~/app/local';
import { useReady } from '~/app/motion';
import { newId } from '~/domain/types';
import { authClient } from '~/lib/auth-client';
import { getAuthSession } from '~/lib/auth.functions';
import { fetchFamilies, sendDelete, startFamily } from '~/server/functions';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/dashboard')({
  beforeLoad: async () => {
    const session = await getAuthSession();
    if (!session) throw redirect({ to: '/sign-in' });
    return { user: session.user };
  },
  loader: () => fetchFamilies(),
  head: () => seo({ title: `Your families · ${config.name}`, noindex: true }),
  component: DashboardPage
});

function DashboardPage() {
  const ready = useReady();
  const { user } = Route.useRouteContext();
  const reply = Route.useLoaderData();
  const router = useRouter();
  const navigate = Route.useNavigate();
  const [local, setLocal] = useState(0);
  const [step, setStep] = useState('');
  const [problem, setProblem] = useState('');
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState('');
  useEffect(() => {
    void readLocal().then((found) => setLocal(found?.family.person.length ?? 0));
  }, []);
  const families = reply.ok ? reply.data : [];
  return (
    <div className='flex min-h-dvh flex-col'>
      <header className='flex h-14 shrink-0 items-center justify-between border-b border-border pr-3 pl-4'>
        <Wordmark />
        <Button
          variant='ghost'
          onClick={async () => {
            await authClient.signOut();
            void navigate({ to: '/' });
          }}
        >
          Sign out
        </Button>
      </header>
      <main className='mx-auto w-full max-w-[60rem] flex-1 px-5 py-10 md:py-16'>
        <h1 className='font-heading text-[2.375rem] leading-[1.06] md:text-[2.875rem]'>Your families</h1>
        <div className='mt-8 grid gap-12 md:grid-cols-[1fr_19rem] md:gap-16'>
          <div className='grid content-start gap-6'>
            {local ? (
              <section className='grid gap-3 border border-border bg-[#f8e9c8] p-4'>
                <h2 className='font-heading text-xl leading-tight'>A river is waiting in this browser</h2>
                <p className='text-[0.9375rem]'>
                  It has {local} {local === 1 ? 'person' : 'people'} and isn't saved to your account yet.
                </p>
                <Button
                  className='justify-self-start'
                  disabled={Boolean(step)}
                  onClick={async () => {
                    setStep('Saving your river…');
                    setProblem('');
                    try {
                      const kept = await keepLocalFamily(setStep);
                      if (kept?.lostPhotos) setProblem(`${kept.lostPhotos} ${kept.lostPhotos === 1 ? 'photo' : 'photos'} could not be sent. Try again.`);
                      else if (kept) return void navigate({ to: '/dashboard/$familyId', params: { familyId: kept.familyId } });
                    } catch (failure) {
                      setProblem((failure as Error).message);
                    }
                    setStep('');
                    void router.invalidate();
                  }}
                >
                  {step || 'Save it to this account'}
                </Button>
                <Problem>{problem}</Problem>
              </section>
            ) : null}
            {!reply.ok ? (
              <div role='alert' className='grid justify-items-start gap-3'>
                <p>{reply.message}</p>
                <Button variant='outline' onClick={() => void router.invalidate()}>
                  Try again
                </Button>
              </div>
            ) : families.length ? (
              <ul className='border-t border-border'>
                {families.map((family) => (
                  <li key={family.id} className='border-b border-border py-4'>
                    <div className='flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1'>
                      <Link to='/dashboard/$familyId' params={{ familyId: family.id }} className='link font-heading text-2xl leading-tight'>
                        {family.name}
                      </Link>
                      <span className='text-[0.9375rem]'>
                        {family.people} {family.people === 1 ? 'person' : 'people'}, you are {family.role === 'keeper' ? 'the keeper' : `a ${family.role}`}
                      </span>
                    </div>
                    {family.role === 'keeper' ? (
                      deleting === family.id ? (
                        <div className='mt-3 grid gap-3 border border-destructive p-3 text-sm'>
                          <p>Delete “{family.name}” with its {family.people} people, stories, photos, and history, for everyone? This can't be undone. Export a file first if you are not sure.</p>
                          <div className='flex gap-2'>
                            <Button
                              size='sm'
                              variant='destructive'
                              onClick={async () => {
                                const gone = await sendDelete({ data: { familyId: family.id } }).catch(() => null);
                                toast(gone?.ok ? `“${family.name}” is deleted` : (gone?.message ?? 'The connection dropped. Try again.'));
                                setDeleting('');
                                void router.invalidate();
                              }}
                            >
                              Delete for everyone
                            </Button>
                            <Button size='sm' variant='ghost' onClick={() => setDeleting('')}>
                              Keep it
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <button type='button' className='link mt-1 text-[0.8125rem] text-muted-foreground' onClick={() => setDeleting(family.id)}>
                          Delete
                        </button>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : local ? null : (
              <p className='leading-relaxed'>No family yet. Start one here, or open an invitation from a relative.</p>
            )}
            <form
              className='grid max-w-sm gap-3 pt-2'
              onSubmit={async (event) => {
                event.preventDefault();
                const made = await startFamily({ data: { id: newId(20), name, ops: '[]' } }).catch(() => null);
                if (made?.ok) void navigate({ to: '/dashboard/$familyId', params: { familyId: made.data.id } });
                else toast(made?.message ?? 'The connection dropped. Try again.');
              }}
            >
              <TextField label='Start another family' value={name} onValue={setName} placeholder='The Corkums of Halifax' maxLength={80} required autoComplete='off' />
              <Button type='submit' variant='outline' className='justify-self-start' disabled={!ready}>
                Start
              </Button>
            </form>
          </div>
          <section className='content-start'>
            <h2 className='font-heading text-xl'>Your account</h2>
            <p className='mt-2 text-[0.9375rem] break-words'>
              {user.name}
              <br />
              {user.email}
            </p>
            {user.emailVerified ? <p className='field-note mt-1'>Email confirmed</p> : <ConfirmEmail email={user.email} onDone={() => void router.invalidate()} />}
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

function ConfirmEmail({ email, onDone }: { email: string; onDone: () => void }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const send = async () => {
    setBusy(true);
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: 'email-verification' }).catch(() => ({ error: { message: '' } }));
    setBusy(false);
    setProblem(error ? authMessage(error, 'The code could not be sent. Try again in a moment.') : '');
    setSent(!error);
  };
  return (
    <form
      className='mt-3 grid gap-3'
      onSubmit={async (event) => {
        event.preventDefault();
        if (!sent) return void send();
        setBusy(true);
        const { error } = await authClient.emailOtp.verifyEmail({ email, otp: code }).catch(() => ({ error: { message: '' } }));
        setBusy(false);
        if (error) return setProblem(authMessage(error, 'The code could not be checked. Try again.'));
        toast('Your email is confirmed');
        onDone();
      }}
    >
      <p className='field-note'>Not confirmed yet. {config.name} emails invitations for you once it is.</p>
      {sent ? <CodeField value={code} onValue={setCode} /> : null}
      <Problem>{problem}</Problem>
      <Button type='submit' size='sm' variant='outline' className='justify-self-start' disabled={busy || (sent && code.length < 6)}>
        {sent ? 'Confirm' : 'Send me a code'}
      </Button>
    </form>
  );
}
