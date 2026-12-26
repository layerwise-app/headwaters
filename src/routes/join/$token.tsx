import { useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { config } from '~/config';
import { Problem } from '~/app/account';
import { QuietPage } from '~/app/Frame';
import { useReady } from '~/app/motion';
import { getAuthSession } from '~/lib/auth.functions';
import { fetchInvitation, sendAccept } from '~/server/functions';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/join/$token')({
  loader: async ({ params }) => {
    const [invitation, session] = await Promise.all([fetchInvitation({ data: { token: params.token } }), getAuthSession()]);
    return { invitation, name: session?.user.name ?? '' };
  },
  head: () => seo({ title: `An invitation · ${config.name}`, description: 'You are invited to a family river.', noindex: true }),
  headers: () => ({ 'referrer-policy': 'no-referrer', 'cache-control': 'private, no-store' }),
  component: JoinPage
});

const CLOSED = {
  used: ['This invitation was used', 'Each invitation works once. If it was you, sign in to find the family. If not, ask for a new one.'],
  expired: ['This invitation has expired', `Invitations last ${config.limits.invitationDays} days. Ask the person who sent it for a new one.`],
  missing: ['No invitation here', 'It was cancelled, or the link isn\'t complete. Check that you copied all of it.'],
  joined: ['You are already in', 'You used this invitation before, and the river is open to you.']
} as const;

function JoinPage() {
  const { invitation, name } = Route.useLoaderData();
  const { token } = Route.useParams();
  const navigate = Route.useNavigate();
  const ready = useReady();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const next = `/join/${token}`;
  if (!invitation.ok) {
    return (
      <QuietPage title='This page could not be opened'>
        <p>{invitation.message}</p>
      </QuietPage>
    );
  }
  const { state, family, from, role, familyId } = invitation.data;
  if (state !== 'open') {
    const [title, text] = CLOSED[state];
    return (
      <QuietPage title={title}>
        <p className='leading-relaxed'>{text}</p>
        <Button asChild className='mt-6' variant={state === 'joined' ? 'default' : 'outline'}>
          {state === 'joined' ? (
            <Link to='/dashboard/$familyId' params={{ familyId }}>
              Open the river
            </Link>
          ) : (
            <Link to='/'>See the sample river</Link>
          )}
        </Button>
      </QuietPage>
    );
  }
  return (
    <QuietPage title={`${from} invites you to ${family}`}>
      <p className='leading-relaxed'>
        Every person in the family is a stream on this river. {role === 'relative' ? 'You can add people, dates, photos, and stories, and fix what is wrong.' : 'You can follow the river and read the stories.'}
      </p>
      {name ? (
        <div className='mt-6 grid justify-items-start gap-4'>
          <Problem>{problem}</Problem>
          <Button
            size='lg'
            disabled={busy || !ready}
            onClick={async () => {
              setBusy(true);
              const reply = await sendAccept({ data: { token } }).catch(() => null);
              if (reply?.ok) return void navigate({ to: '/dashboard/$familyId', params: { familyId: reply.data.familyId } });
              setBusy(false);
              setProblem(reply?.message ?? 'The connection dropped. Try again.');
            }}
          >
            {busy ? 'Opening…' : `Join as ${name}`}
          </Button>
        </div>
      ) : (
        <div className='mt-6 flex flex-wrap items-center gap-3'>
          <Button asChild size='lg'>
            <Link to='/sign-up' search={{ next }}>
              Create an account to join
            </Link>
          </Button>
          <Button asChild size='lg' variant='outline'>
            <Link to='/sign-in' search={{ next }}>
              Sign in
            </Link>
          </Button>
        </div>
      )}
    </QuietPage>
  );
}
