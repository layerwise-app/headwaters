import { useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { Textarea } from '~/components/ui/textarea';
import { config } from '~/config';
import { Problem } from '~/app/account';
import { useEarlyText } from '~/app/forms';
import { QuietPage } from '~/app/Frame';
import { useReady } from '~/app/motion';
import { fetchAskPage, sendAnswerPage } from '~/server/functions';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/ask/$token')({
  loader: ({ params }) => fetchAskPage({ data: { token: params.token } }),
  // A link preview never repeats the questions: they can name people.
  head: () => seo({ title: `Questions for you · ${config.name}`, description: 'A relative has a few questions about the family.', noindex: true }),
  headers: () => ({ 'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer', 'cache-control': 'private, no-store' }),
  component: AskPage
});

function AskPage() {
  const reply = Route.useLoaderData();
  const { token } = Route.useParams();
  const ready = useReady();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState(0);
  if (!reply.ok) {
    return (
      <QuietPage title='These questions are closed'>
        <p className='leading-relaxed'>{reply.message}</p>
        <Button asChild variant='outline' className='mt-6'>
          <Link to='/'>See the sample river</Link>
        </Button>
      </QuietPage>
    );
  }
  const page = reply.data;
  if (sent) {
    return (
      <QuietPage title={`Thank you, ${page.name}`}>
        <p className='text-lg leading-relaxed'>
          {sent} {sent === 1 ? 'answer is' : 'answers are'} on the way to {page.from}, who reads {sent === 1 ? 'it' : 'them'} before anyone else does. You can close this page.
        </p>
        <Button
          variant='outline'
          className='mt-6'
          onClick={() => {
            setAnswers({});
            setSent(0);
          }}
        >
          I remembered something else
        </Button>
      </QuietPage>
    );
  }
  return (
    <QuietPage wide title={`${page.questions.length} questions for ${page.name}`}>
      <div className='text-lg leading-relaxed'>
        {page.greeting ? <p className='mb-3 whitespace-pre-line'>{page.greeting}</p> : null}
        <p>
          From {page.from}. Answer the ones you can, in your own words. A few words are enough, and “I don't know, but…” is a good start.
        </p>
      </div>
      <form
        className='mt-10 grid gap-12'
        onSubmit={async (event) => {
          event.preventDefault();
          const filled = Object.entries(answers).filter(([, text]) => text.trim()).map(([questionId, text]) => ({ questionId, text }));
          if (!filled.length) return setProblem('Write at least 1 answer. A few words are enough.');
          setBusy(true);
          setProblem('');
          const saved = await sendAnswerPage({ data: { token, answers: filled } }).catch(() => null);
          setBusy(false);
          if (saved?.ok) {
            setSent(saved.data.saved);
            window.scrollTo(0, 0);
          } else setProblem(saved?.message ?? 'The connection dropped. Your answers are still here. Try again.');
        }}
      >
        {page.questions.map((question, n) => (
          <div key={question.id} className='grid gap-4'>
            <label htmlFor={question.id} className='font-heading text-[1.75rem] leading-[1.15] text-balance'>
              {n + 1}. {question.text}
            </label>
            {question.photo ? (
              <div className='relative w-fit max-w-full'>
                <img src={`/api/photo/asked/${encodeURIComponent(question.photo.id)}?ask=${encodeURIComponent(token)}`} alt={question.photo.alt} width={question.photo.width} height={question.photo.height} className='block h-auto max-h-[34rem] w-auto max-w-full border border-border' />
                {question.marks.map((mark) => (
                  <span key={`${mark.x}${mark.y}`} aria-hidden='true' className='absolute grid size-8 -translate-x-1/2 place-items-center border-2 border-foreground bg-ochre text-lg leading-none font-semibold' style={{ left: `${mark.x * 100}%`, top: `${Math.min(90, mark.y * 100 + 15)}%` }}>
                    ?
                  </span>
                ))}
              </div>
            ) : null}
            <AnswerBox id={question.id} value={answers[question.id] ?? ''} onValue={(text) => setAnswers((old) => ({ ...old, [question.id]: text }))} />
          </div>
        ))}
        <div className='grid justify-items-start gap-4'>
          <Problem>{problem}</Problem>
          <Button type='submit' size='lg' disabled={!ready || busy}>
            {busy ? 'Sending…' : `Send to ${page.from}`}
          </Button>
        </div>
      </form>
    </QuietPage>
  );
}

function AnswerBox({ id, value, onValue }: { id: string; value: string; onValue: (value: string) => void }) {
  const ref = useEarlyText<HTMLTextAreaElement>(value, onValue);
  return <Textarea ref={ref} id={id} rows={4} maxLength={8000} className='text-lg! leading-relaxed' value={value} onChange={(event) => onValue(event.target.value)} />;
}
