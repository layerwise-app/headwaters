import { useEffect } from 'react';
import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { config } from '~/config';
import { QuietPage, SiteFooter } from '~/app/Frame';
import { useReady } from '~/app/motion';
import { RiverApp, riverSearch } from '~/app/RiverApp';
import { useReaderStore } from '~/app/store';
import { fetchReaderVersion, fetchReaderView } from '~/server/functions';
import type { Family } from '~/domain/types';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/r/$token')({
  validateSearch: riverSearch,
  loader: ({ params }) => fetchReaderView({ data: { token: params.token } }),
  staleTime: Infinity,
  // A link preview says nothing about the family, not even its name.
  head: () => {
    const head = seo({ title: `A family river · ${config.name}`, description: 'Someone shared their family river with you.', noindex: true });
    return { ...head, meta: [...head.meta.filter((tag) => !('name' in tag && tag.name === 'robots')), { name: 'robots', content: 'noindex, nofollow, noarchive' }, { name: 'referrer', content: 'no-referrer' }] };
  },
  headers: () => ({ 'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer', 'cache-control': 'private, no-store' }),
  component: ReaderPage
});

function ReaderPage() {
  const reply = Route.useLoaderData();
  const mounted = useReady();
  if (!reply.ok) {
    return (
      <QuietPage title='This river is closed'>
        <p className='leading-relaxed'>{reply.message}</p>
        <Button asChild variant='outline' className='mt-6'>
          <Link to='/'>See the sample river</Link>
        </Button>
      </QuietPage>
    );
  }
  if (!mounted) return <p className='p-8'>Drawing the river…</p>;
  return <Reader family={reply.data.family} version={reply.data.version} />;
}

function Reader({ family, version }: { family: Family; version: number }) {
  const { token } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const store = useReaderStore(family, token);
  // Closes this page soon after the link is turned off, and brings in news.
  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      const reply = await fetchReaderVersion({ data: { token } }).catch(() => null);
      if (reply && (reply.ok ? reply.data.version !== version : reply.code === 'not-found')) await router.invalidate();
    };
    const timer = setInterval(check, 6000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [router, token, version]);
  return (
    <RiverApp
      store={store}
      search={search}
      onSearch={(next, replace) => void navigate({ search: next, replace, resetScroll: false })}
      intro={
        <p>
          {family.person.length} {family.person.length === 1 ? 'person' : 'people'}. People who are alive today appear only as “Living”.
        </p>
      }
      account={<span className='text-sm text-muted-foreground'>Reading only</span>}
      empty={<p className='p-8'>There is nobody on this river yet.</p>}
      footer={<SiteFooter />}
    />
  );
}
