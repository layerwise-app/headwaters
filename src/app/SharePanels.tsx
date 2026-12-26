// Relatives, invitations, the reader link, and questions for 1 person.

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { Textarea } from '~/components/ui/textarea';
import { config } from '~/config';
import { fullName, type Index } from '~/domain/family';
import { findGaps } from '~/domain/gaps';
import type { Role } from '~/domain/types';
import { fetchAsks, fetchMembers, sendAsk, sendCancel, sendCloseAsk, sendDecision, sendInvitation, sendReaderLink, sendRole } from '~/server/functions';
import type { Reply } from '~/server/request';
import { Field, SelectField, TextField } from './forms';
import { PanelTitle, Waiting } from './panels';
import { Section } from './PersonPanel';
import type { Store } from './store';

const LOST = 'The connection dropped. Try again.';
type Got<T> = T extends Promise<Reply<infer D>> ? D : never;
type Members = Got<ReturnType<typeof fetchMembers>>;
type Asks = Got<ReturnType<typeof fetchAsks>>;

function useLoaded<T>(load: () => Promise<Reply<T>>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const again = useCallback(async () => {
    try {
      const reply = await load();
      if (reply.ok) setData(reply.data);
      setError(reply.ok ? '' : reply.message);
    } catch {
      setError(LOST);
    }
  }, [load]);
  useEffect(() => void again(), [again]);
  return { data, error, again };
}
/** Runs a server call and turns a lost connection into words. */
async function call<T>(run: Promise<Reply<T>>): Promise<Reply<T>> {
  return run.catch((): Reply<T> => ({ ok: false, message: LOST, code: 'broken' }));
}
function Failed({ text, again }: { text: string; again: () => void }) {
  return (
    <div role='alert' className='px-5 pb-6 text-[0.9375rem]'>
      <p>{text}</p>
      <Button size='sm' variant='outline' className='mt-3' onClick={again}>
        Try again
      </Button>
    </div>
  );
}

export function CopyLink({ link, label }: { link: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className='grid gap-1.5'>
      <div className='flex border border-border bg-background'>
        <input readOnly aria-label={label} value={link} className='min-w-0 flex-1 px-3 text-sm focus-visible:outline-offset-[-3px]' onFocus={(event) => event.target.select()} />
        <Button
          type='button'
          size='sm'
          variant='secondary'
          className='h-10 border-0 border-l border-border'
          onClick={() => {
            navigator.clipboard.writeText(link).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2500);
              },
              () => toast('Copying is blocked here. Select the link and copy it yourself.')
            );
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <span className='sr-only' role='status'>
        {copied ? 'Link copied' : ''}
      </span>
    </div>
  );
}
function MailState({ email, sent, reason }: { email: string; sent: boolean; reason: string }) {
  if (!email) return null;
  return <p className='text-sm'>{sent ? `We emailed it to ${email}.` : `The link is saved, but no email went out. ${reason}`}</p>;
}

const ROLES: [Role, string][] = [
  ['keeper', 'Keeper'],
  ['relative', 'Relative'],
  ['reader', 'Reader']
];
const date = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

export function RelativesPanel({ store, index, userId, onLeft }: { store: Store; index: Index; userId: string; onLeft: () => void }) {
  const familyId = store.family.id;
  const load = useCallback(() => fetchMembers({ data: { familyId } }), [familyId]);
  const { data, error, again } = useLoaded<Members>(load);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('relative');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [made, setMade] = useState<{ link: string; expiresAt: number; email: string; sent: boolean; reason: string } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const keeper = store.role === 'keeper';
  const act = async (run: Promise<Reply<unknown>>, done: string) => {
    const reply = await call(run);
    toast(reply.ok ? done : reply.message);
    if (reply.ok) void again();
    return reply.ok;
  };
  return (
    <>
      <PanelTitle note='Relatives add and change. Readers look. The keeper decides who comes in.'>Relatives</PanelTitle>
      {error ? <Failed text={error} again={() => void again()} /> : null}
      {!data && !error ? <Waiting>Loading relatives…</Waiting> : null}
      {data ? (
        <>
          <Section title={`${data.members.length} ${data.members.length === 1 ? 'member' : 'members'}`}>
            <ul className='grid grid-cols-1 gap-3 text-[0.9375rem]'>
              {data.members.map((member) => (
                <li key={member.userId} className='flex items-center justify-between gap-3'>
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate'>{member.userId === userId ? `${member.name} (you)` : member.name}</span>
                    <span className='field-note block truncate'>{member.email}</span>
                    {index.people.has(member.personId) ? <span className='field-note block truncate'>On the river as {fullName(index.people.get(member.personId))}</span> : null}
                  </span>
                  {keeper ? (
                    <select
                      aria-label={`Role of ${member.name}`}
                      value={member.role}
                      className='h-9 shrink-0 border border-border bg-background px-2 text-sm'
                      onChange={(event) => {
                        const next = event.target.value as Role | 'remove';
                        void act(sendRole({ data: { familyId, userId: member.userId, role: next } }), next === 'remove' ? `${member.name} can't open this river any more` : `${member.name} is now a ${next}`);
                      }}
                    >
                      {ROLES.map(([key, text]) => (
                        <option key={key} value={key}>
                          {text}
                        </option>
                      ))}
                      {member.userId === userId ? null : <option value='remove'>Remove…</option>}
                    </select>
                  ) : (
                    <span className='shrink-0 capitalize'>{member.role}</span>
                  )}
                </li>
              ))}
            </ul>
            {keeper && data.members.filter((member) => member.role === 'keeper').length === 1 ? null : (
              <div className='mt-4'>
                {leaving ? (
                  <div className='flex items-center gap-2 text-sm'>
                    <span className='mr-auto'>Leave this family?</span>
                    <Button size='sm' variant='destructive' onClick={async () => (await act(sendRole({ data: { familyId, userId, role: 'remove' } }), 'You left this family')) && onLeft()}>
                      Leave
                    </Button>
                    <Button size='sm' variant='ghost' onClick={() => setLeaving(false)}>
                      Stay
                    </Button>
                  </div>
                ) : (
                  <button type='button' className='link text-sm' onClick={() => setLeaving(true)}>
                    Leave this family
                  </button>
                )}
              </div>
            )}
          </Section>
          {keeper ? (
            <Section title='Invite someone'>
              {made ? (
                <div className='grid gap-3' role='status'>
                  <p className='text-[0.9375rem]'>Send this link. It works once, until {date.format(made.expiresAt)}.</p>
                  <CopyLink link={made.link} label='Invitation link' />
                  <MailState {...made} />
                  <Button size='sm' variant='outline' className='justify-self-start' onClick={() => setMade(null)}>
                    Invite another
                  </Button>
                </div>
              ) : (
                <form
                  className='grid gap-4'
                  onSubmit={async (event) => {
                    event.preventDefault();
                    setBusy(true);
                    const reply = await call(sendInvitation({ data: { familyId, role, name, email } }));
                    setBusy(false);
                    setProblem(reply.ok ? '' : reply.message);
                    if (!reply.ok) return;
                    setMade(reply.data);
                    setName('');
                    setEmail('');
                    void again();
                  }}
                >
                  <TextField label='Name' value={name} onValue={setName} autoComplete='off' placeholder='Aunt Carol' />
                  <TextField label='Email, if we should send it' type='email' value={email} onValue={setEmail} autoComplete='off' hint='Leave this empty to send the link yourself.' />
                  <SelectField<Role> label='They can' value={role} onValue={setRole} options={[['relative', 'Add and change (relative)'], ['reader', 'Only look (reader)']]} hint={role === 'reader' ? 'Readers see living people only as “Living”, unless you show them.' : undefined} />
                  {problem ? <p role='alert' className='border-l-4 border-line pl-3 text-sm'>{problem}</p> : null}
                  <Button type='submit' className='justify-self-start' disabled={busy}>
                    {busy ? 'Making the link…' : 'Make an invitation'}
                  </Button>
                </form>
              )}
              {data.invitations.length ? (
                <ul className='mt-5 grid gap-2 border-t border-rule pt-4 text-sm'>
                  {data.invitations.map((invitation) => (
                    <li key={invitation.id} className='flex items-baseline justify-between gap-3'>
                      <span>
                        {invitation.name || invitation.email || 'Someone'}, {invitation.role}
                        <span className='field-note block'>Not used yet, until {date.format(invitation.expiresAt)}</span>
                      </span>
                      <button type='button' className='link' onClick={() => void act(sendCancel({ data: { familyId, id: invitation.id } }), 'Invitation cancelled')}>
                        Cancel it
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </Section>
          ) : null}
          {keeper && config.features.readerLinks ? (
            <Section title='Reader link'>
              {data.readerToken ? (
                <div className='grid gap-3 text-[0.9375rem]'>
                  <p>Anyone with this link can look at the river without an account. Living people appear only as “Living”, and search engines are told to stay away.</p>
                  <CopyLink link={`${location.origin}/r/${data.readerToken}`} label='Reader link' />
                  <Button size='sm' variant='destructive' className='justify-self-start' onClick={() => void act(sendReaderLink({ data: { familyId, on: false } }), 'The reader link is off. It will never work again.')}>
                    Turn it off
                  </Button>
                </div>
              ) : (
                <div className='grid gap-3 text-[0.9375rem]'>
                  <p>A link for looking only, without an account. You can turn it off at any time.</p>
                  <Button size='sm' variant='secondary' className='justify-self-start' onClick={() => void act(sendReaderLink({ data: { familyId, on: true } }), 'The reader link is on')}>
                    Make a reader link
                  </Button>
                </div>
              )}
            </Section>
          ) : null}
        </>
      ) : null}
    </>
  );
}

type Question = { text: string; personId: string; photoId: string };

export function AskPanel({ store, personId, onOpen }: { store: Store; personId: string; onOpen: (id: string) => void }) {
  const familyId = store.family.id;
  const { min, max } = config.limits.askQuestions;
  const load = useCallback(() => fetchAsks({ data: { familyId } }), [familyId]);
  const { data, error, again } = useLoaded<Asks>(load);
  const [writing, setWriting] = useState(false);
  const gaps = findGaps(store.family);
  const start = (): Question[] => {
    const near = gaps.filter((gap) => gap.personId === personId);
    const picked = [...near, ...gaps.filter((gap) => !near.includes(gap))].slice(0, min).map(({ question, personId: who, photoId }) => ({ text: question, personId: who, photoId }));
    while (picked.length < min) picked.push({ text: '', personId: '', photoId: '' });
    return picked;
  };
  const [questions, setQuestions] = useState<Question[]>(start);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [greeting, setGreeting] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [made, setMade] = useState<{ link: string; email: string; sent: boolean; reason: string } | null>(null);
  const open = writing || (data && !data.length && !made);
  const waiting = (data ?? []).flatMap((ask) => ask.answers.filter((answer) => answer.status === 'waiting').map((answer) => ({ ask, answer })));
  const spare = gaps.filter((gap) => !questions.some((question) => question.text === gap.question)).slice(0, 6);
  return (
    <>
      <PanelTitle note={`Make a page for 1 relative with ${min} to ${max} questions. They need no account, and nothing is added until you approve it.`}>Ask a relative</PanelTitle>
      {error ? <Failed text={error} again={() => void again()} /> : null}
      {!data && !error ? <Waiting>Loading questions…</Waiting> : null}
      {waiting.length ? (
        <Section title={`${waiting.length} ${waiting.length === 1 ? 'answer' : 'answers'} to read`}>
          <ul className='grid gap-6'>
            {waiting.map(({ ask, answer }) => (
              <Answer key={answer.id} familyId={familyId} teller={ask.name} question={ask.questions.find((question) => question.id === answer.questionId)?.text ?? ''} personId={ask.questions.find((question) => question.id === answer.questionId)?.personId ?? ''} answer={answer} onDone={() => void again()} onOpen={onOpen} />
            ))}
          </ul>
        </Section>
      ) : null}
      {made ? (
        <Section title='Ready to send'>
          <div className='grid gap-3 text-[0.9375rem]' role='status'>
            <p>Send this private link. Answers wait here until you read them.</p>
            <CopyLink link={made.link} label='Private link to the questions' />
            <MailState {...made} />
          </div>
        </Section>
      ) : null}
      {open ? (
        <Section title='New questions'>
          <form
            className='grid gap-4'
            onSubmit={async (event) => {
              event.preventDefault();
              const asked = questions.filter((question) => question.text.trim());
              if (asked.length < min) return setProblem(`Write at least ${min} questions.`);
              setBusy(true);
              const reply = await call(sendAsk({ data: { familyId, name, email, greeting, questions: asked } }));
              setBusy(false);
              setProblem(reply.ok ? '' : reply.message);
              if (!reply.ok) return;
              setMade(reply.data);
              setWriting(false);
              setName('');
              setEmail('');
              setGreeting('');
              void again();
            }}
          >
            <TextField label='Who are you asking?' value={name} onValue={setName} autoComplete='off' placeholder='Uncle Tom' />
            <TextField label='Their email, if we should send it' type='email' value={email} onValue={setEmail} autoComplete='off' hint='Leave this empty to send the link yourself.' />
            <Field label='A few words first, if you like'>{(props) => <Textarea {...props} rows={2} value={greeting} onChange={(event) => setGreeting(event.target.value)} />}</Field>
            <fieldset className='grid gap-2'>
              <legend className='mb-1.5 text-sm font-medium'>Questions</legend>
              {questions.map((question, n) => (
                <div key={n} className='flex items-start gap-2'>
                  <span className='w-4 pt-2.5 text-sm tabular-nums'>{n + 1}</span>
                  <Textarea aria-label={`Question ${n + 1}`} rows={2} className='min-h-0' value={question.text} maxLength={300} onChange={(event) => setQuestions(questions.map((item, i) => (i === n ? { ...item, text: event.target.value } : item)))} />
                  {questions.length > min ? (
                    <button type='button' className='px-2 py-2 hover:bg-accent' aria-label={`Take question ${n + 1} away`} onClick={() => setQuestions(questions.filter((_, i) => i !== n))}>
                      ×
                    </button>
                  ) : null}
                </div>
              ))}
            </fieldset>
            {questions.length < max ? (
              <div className='grid gap-1.5'>
                <p className='field-note'>Add 1 of these, or your own:</p>
                <ul className='grid gap-1 text-sm'>
                  {spare.map((gap) => (
                    <li key={gap.key}>
                      <button type='button' className='link text-left' onClick={() => setQuestions([...questions, { text: gap.question, personId: gap.personId, photoId: gap.photoId }])}>
                        {gap.question}
                      </button>
                    </li>
                  ))}
                  <li>
                    <button type='button' className='link text-left font-medium' onClick={() => setQuestions([...questions, { text: '', personId: '', photoId: '' }])}>
                      Write another question
                    </button>
                  </li>
                </ul>
              </div>
            ) : null}
            {problem ? <p role='alert' className='border-l-4 border-line pl-3 text-sm'>{problem}</p> : null}
            <Button type='submit' className='justify-self-start' disabled={busy}>
              {busy ? 'Making the page…' : 'Make the page'}
            </Button>
          </form>
        </Section>
      ) : data ? (
        <div className='border-t border-border px-5 py-5'>
          <Button
            variant='secondary'
            size='sm'
            onClick={() => {
              setQuestions(start());
              setMade(null);
              setWriting(true);
            }}
          >
            Ask someone else
          </Button>
        </div>
      ) : null}
      {data?.length ? (
        <Section title='Asked before'>
          <ul className='grid gap-4 text-[0.9375rem]'>
            {data.map((ask) => (
              <li key={ask.id} className='grid gap-2'>
                <p className='flex justify-between gap-3'>
                  <span>
                    {ask.name}
                    <span className='field-note block'>
                      {ask.questions.length} questions, {ask.answers.length} {ask.answers.length === 1 ? 'answer' : 'answers'}
                      {ask.closed ? ', closed' : ''}
                    </span>
                  </span>
                  {ask.closed ? null : (
                    <button
                      type='button'
                      className='link self-start text-sm'
                      onClick={async () => {
                        const reply = await call(sendCloseAsk({ data: { familyId, id: ask.id } }));
                        toast(reply.ok ? 'The page is closed' : reply.message);
                        void again();
                      }}
                    >
                      Close the page
                    </button>
                  )}
                </p>
                {ask.closed || made?.link === ask.link ? null : <CopyLink link={ask.link} label={`Link for ${ask.name}`} />}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}

function Answer({ familyId, teller, question, personId, answer, onDone, onOpen }: { familyId: string; teller: string; question: string; personId: string; answer: { id: string; text: string }; onDone: () => void; onOpen: (id: string) => void }) {
  const [text, setText] = useState(answer.text);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const decide = async (keep: boolean) => {
    setBusy(true);
    const reply = await call(sendDecision({ data: { familyId, id: answer.id, keep, text, title } }));
    setBusy(false);
    toast(reply.ok ? (keep ? `Kept as a story, told by ${teller}` : 'Left out') : reply.message);
    onDone();
    if (reply.ok && keep && personId) onOpen(personId);
  };
  return (
    <li className='grid gap-3'>
      <p className='font-heading text-lg leading-snug italic'>{question}</p>
      <Textarea aria-label={`${teller}'s answer`} rows={4} value={text} onChange={(event) => setText(event.target.value)} />
      <TextField label='Title for the story' value={title} onValue={setTitle} autoComplete='off' placeholder={question} />
      <div className='flex items-center gap-2'>
        <Button size='sm' disabled={busy} onClick={() => void decide(true)}>
          Keep as a story
        </Button>
        <Button size='sm' variant='ghost' disabled={busy} onClick={() => void decide(false)}>
          Leave it out
        </Button>
        <span className='field-note ml-auto'>From {teller}</span>
      </div>
    </li>
  );
}
