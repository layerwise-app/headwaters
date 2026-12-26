import { useEffect, useState } from 'react';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { config } from '~/config';
import { AddForm } from '~/app/AddForm';
import { QuietPage } from '~/app/Frame';
import { RiverApp, riverSearch } from '~/app/RiverApp';
import { useServerStore, type ServerFamily } from '~/app/store';
import { indexFamily } from '~/domain/family';
import { getAuthSession } from '~/lib/auth.functions';
import { fetchFamily } from '~/server/functions';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/dashboard_/$familyId')({
  validateSearch: riverSearch,
  beforeLoad: async ({ location }) => {
    const session = await getAuthSession();
    if (!session) throw redirect({ to: '/sign-in', search: { next: location.pathname } });
    return { user: session.user };
  },
  loader: ({ params }) => fetchFamily({ data: { familyId: params.familyId } }),
  staleTime: Infinity,
  gcTime: 0,
  head: () => seo({ title: `Family river · ${config.name}`, noindex: true }),
  headers: () => ({ 'cache-control': 'private, no-store' }),
  pendingComponent: () => (
    <QuietPage title='Your river'>
      <p role='status'>Drawing the river…</p>
    </QuietPage>
  ),
  component: FamilyPage
});

function FamilyPage() {
  const reply = Route.useLoaderData();
  // The river depends on the size of the window, so it's drawn in the browser.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  if (!reply.ok) {
    return (
      <QuietPage title='No river here'>
        <p className='leading-relaxed'>{reply.message}</p>
        <Button asChild variant='outline' className='mt-6'>
          <Link to='/dashboard'>Your families</Link>
        </Button>
      </QuietPage>
    );
  }
  if (!ready) return <p className='p-8'>Drawing the river…</p>;
  return <FamilyRiver key={reply.data.family.id} start={reply.data} />;
}

function FamilyRiver({ start }: { start: ServerFamily }) {
  const { user } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const store = useServerStore(start, user.id);
  const count = store.family.person.length;
  return (
    <RiverApp
      store={store}
      search={search}
      userId={user.id}
      onLeft={() => void navigate({ to: '/dashboard' })}
      onSearch={(next, replace) => void navigate({ search: next, replace, resetScroll: false })}
      intro={
        <p>
          {count} {count === 1 ? 'person' : 'people'}. You are {store.role === 'keeper' ? 'the keeper' : `a ${store.role}`} here.
          {store.role === 'reader' ? ' Living people appear only as “Living”.' : ''}
        </p>
      }
      account={
        <Button asChild variant='outline'>
          <Link to='/dashboard'>Your families</Link>
        </Button>
      }
      menu={
        <DropdownMenuItem asChild>
          <Link to='/dashboard'>Your account</Link>
        </DropdownMenuItem>
      }
      empty={
        store.canEdit ? (
          <div className='mx-auto max-w-sm px-5 py-16'>
            <AddForm store={store} index={indexFamily(store.family)} kind='alone' anchorId='' title='The first person' onDone={(id) => void navigate({ search: { person: id } })} />
          </div>
        ) : (
          <p className='p-8'>There is nobody on this river yet.</p>
        )
      }
    />
  );
}
