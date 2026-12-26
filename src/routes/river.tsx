import { useEffect, useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { config } from '~/config';
import { AddForm } from '~/app/AddForm';
import { QuietPage, SiteFooter } from '~/app/Frame';
import type { LocalFamily } from '~/app/local';
import { RiverApp, riverSearch, type RiverSearch } from '~/app/RiverApp';
import { newLocalFamily, readLocal, useLocalStore } from '~/app/store';
import { indexFamily } from '~/domain/family';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/river')({
  validateSearch: riverSearch,
  head: () => seo({ title: `Your river · ${config.name}`, noindex: true }),
  component: RiverPage
});

function RiverPage() {
  const [start, setStart] = useState<LocalFamily | null>(null);
  useEffect(() => {
    void readLocal().then((found) => setStart(found ?? newLocalFamily()));
  }, []);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  if (!start) {
    return (
      <QuietPage title='Your river'>
        <p role='status'>Looking for your river in this browser…</p>
      </QuietPage>
    );
  }
  return <LocalRiver start={start} search={search} onSearch={(next, replace) => void navigate({ search: next, replace, resetScroll: false })} />;
}

function LocalRiver({ start, search, onSearch }: { start: LocalFamily; search: RiverSearch; onSearch: (next: RiverSearch, replace?: boolean) => void }) {
  const store = useLocalStore(start);
  const count = store.family.person.length;
  return (
    <RiverApp
      store={store}
      search={search}
      onSearch={onSearch}
      intro={
        <>
          <p>
            {count} {count === 1 ? 'person' : 'people'}, kept in this browser.{count < 4 ? ' Choose a stream to add the people around it.' : ''}
          </p>
          {config.features.accounts ? (
            <p className='mt-1'>
              <Link to='/sign-up' className='link'>
                Create an account
              </Link>{' '}
              to save it and invite relatives.
            </p>
          ) : null}
        </>
      }
      account={
        config.features.accounts ? (
          <>
            <Button asChild variant='ghost' className='px-3 max-sm:hidden'>
              <Link to='/sign-in'>Sign in</Link>
            </Button>
            {count ? (
              <Button asChild>
                <Link to='/sign-up'>Save and share</Link>
              </Button>
            ) : null}
          </>
        ) : null
      }
      empty={
        <div className='h-full overflow-y-auto'>
          <div className='mx-auto grid max-w-[60rem] gap-10 px-5 py-10 md:grid-cols-[1fr_22rem] md:gap-16 md:py-20'>
            <div>
              <h1 className='font-heading text-[2.625rem] leading-[1.04] text-balance md:text-[3.5rem]'>Every river starts with 1 stream</h1>
              <p className='mt-5 max-w-[30rem] leading-relaxed'>Start with yourself, or with the person you wonder about most. Then add a parent, and watch the water join. It all stays in this browser until you decide to save it.</p>
              <p className='mt-4 max-w-[30rem] leading-relaxed'>
                Have a file from another program? Use More, then{' '}
                <button type='button' className='link' onClick={() => onSearch({ panel: 'files' })}>
                  Import and export
                </button>
                .
              </p>
            </div>
            <div className='border border-border p-5'>
              <AddForm
                store={store}
                index={indexFamily(store.family)}
                kind='alone'
                anchorId=''
                title='The first person'
                onDone={(id) => {
                  store.setMe(id);
                  onSearch({ person: id });
                }}
              />
            </div>
          </div>
        </div>
      }
      footer={<SiteFooter />}
    />
  );
}
