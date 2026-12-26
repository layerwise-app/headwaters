import { createFileRoute, Link } from '@tanstack/react-router';
import { Button } from '~/components/ui/button';
import { config } from '~/config';
import { yearFrom, birthText, indexFamily } from '~/domain/family';
import { SiteFooter } from '~/app/Frame';
import { PlainList } from '~/app/ListView';
import { useReady } from '~/app/motion';
import { RiverApp, riverSearch } from '~/app/RiverApp';
import { useSampleStore } from '~/app/store';
import { fetchSample } from '~/server/functions';
import { siteUrl } from '~/lib/site';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/')({
  validateSearch: riverSearch,
  loader: () => fetchSample(),
  staleTime: Infinity,
  head: () =>
    seo({
      title: `${config.name}: ${config.tagline.toLowerCase()}`,
      description: config.description,
      path: '/',
      jsonLd: { '@context': 'https://schema.org', '@type': 'WebApplication', name: config.name, url: siteUrl('/'), description: config.description, applicationCategory: 'LifestyleApplication', operatingSystem: 'Any' }
    }),
  component: HomePage
});

function HomePage() {
  const sample = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const store = useSampleStore(sample);
  const mounted = useReady();
  const index = indexFamily(sample);
  const first = Math.floor(Math.min(...sample.person.map((person) => yearFrom(birthText(index, person.id)) ?? Infinity)));
  const intro = (
    <>
      <p className='text-[1.0625rem] leading-normal font-medium'>
        This is a family tree, drawn as a river. It's a sample with an invented family. <span className='pointer-coarse:hidden'>Click</span>
        <span className='hidden pointer-coarse:inline'>Tap</span> any stream to open a person.
      </p>
      <p className='mt-2'>
        {sample.person.length} people since {first}, from the Tisza, West Virginia, and Halifax to Cleveland and Oakland.
      </p>
      <p className='mt-2'>Time runs down. Where 2 streams join, children begin. A dashed bed is a parent nobody knows.</p>
      <Button asChild className='mt-4 sm:hidden'>
        <Link to='/river'>Start your river</Link>
      </Button>
    </>
  );
  if (!mounted) {
    return (
      <div className='px-5 py-20 md:pl-[4.25rem]'>
        <div className='w-[min(25rem,calc(100vw-3rem))]'>
          <h1 className='font-heading text-[2.375rem] leading-[1.02] text-balance md:text-[2.625rem]'>{sample.name}</h1>
          <div className='mt-3 text-[0.9375rem] leading-relaxed'>{intro}</div>
        </div>
        <div className='sr-only'>
          <PlainList family={sample} />
        </div>
      </div>
    );
  }
  return (
    <RiverApp
      store={store}
      search={search}
      onSearch={(next, replace) => void navigate({ search: next, replace, resetScroll: false })}
      intro={intro}
      account={
        <>
          {config.features.accounts ? (
            <Button asChild variant='ghost' className='px-3'>
              <Link to='/sign-in'>Sign in</Link>
            </Button>
          ) : null}
          <Button asChild className='max-sm:hidden'>
            <Link to='/river'>Start your river</Link>
          </Button>
        </>
      }
      footer={
        <SiteFooter>
          The Varga-Bell family is invented, and so are its stories. The faces are real people from old photo archives and free photo libraries, who have nothing to do with it.
        </SiteFooter>
      }
    />
  );
}
