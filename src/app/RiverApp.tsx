// The river and everything around it. The same screen serves the sample, a
// family in this browser, a family on the server, and a reader's link.

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '~/components/ui/dropdown-menu';
import { config } from '~/config';
import type { AddKind } from '~/domain/add';
import { regionKeys } from '~/domain/draw';
import { firstName, fullName, indexFamily, type Index } from '~/domain/family';
import { relate, relationSentence } from '~/domain/kin';
import { layoutRiver, type River } from '~/domain/layout';
import { portraitOf } from '~/domain/portrait';
import { LIVING_NAME } from '~/domain/privacy';
import { AddForm } from './AddForm';
import { Wordmark } from './Frame';
import { ListView } from './ListView';
import { PersonPicker } from './forms';
import { PersonPanel } from './PersonPanel';
import { DuplicatesPanel, FindPanel, HistoryPanel, NamePanel, PanelTitle, PlacesPanel, Waiting, YearPanel } from './panels';
import { dryName, fillFor, RiverMap, type DrySpot, type MapHandle } from './RiverMap';
import type { Store } from './store';

const PrintView = lazy(() => import('./PrintView').then((module) => ({ default: module.PrintView })));
const FilesPanel = lazy(() => import('./FilesPanel').then((module) => ({ default: module.FilesPanel })));
const RelativesPanel = lazy(() => import('./SharePanels').then((module) => ({ default: module.RelativesPanel })));
const AskPanel = lazy(() => import('./SharePanels').then((module) => ({ default: module.AskPanel })));

const PANELS = ['find', 'trace', 'history', 'relatives', 'ask', 'places', 'name', 'same', 'files', 'print'] as const;
type Panel = (typeof PANELS)[number];
export type RiverSearch = { person?: string; to?: string; year?: number; view?: 'list'; panel?: Panel };

export function riverSearch(search: Record<string, unknown>): RiverSearch {
  const id = (value: unknown) => (typeof value === 'string' && /^[\w-]{1,80}$/.test(value) ? value : undefined);
  const year = Number(search.year);
  const out: RiverSearch = {
    person: id(search.person),
    to: id(search.to),
    year: search.year !== undefined && Number.isInteger(year) && year > 0 && year < 3000 ? year : undefined,
    view: search.view === 'list' ? 'list' : undefined,
    panel: PANELS.find((name) => name === search.panel)
  };
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value !== undefined)) as RiverSearch;
}

const query = '(min-width: 768px)';
function useWide(): boolean {
  return useSyncExternalStore(
    (change) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', change);
      return () => media.removeEventListener('change', change);
    },
    () => window.matchMedia(query).matches,
    () => true
  );
}

type Props = {
  store: Store;
  search: RiverSearch;
  onSearch: (next: RiverSearch, replace?: boolean) => void;
  /** Right side of the header. */
  account: ReactNode;
  /** Words under the family's name in the corner of the map. */
  intro: ReactNode;
  footer?: ReactNode;
  /** Shown instead of the river while there is nobody on it. */
  empty?: ReactNode;
  userId?: string;
  onLeft?: () => void;
  menu?: ReactNode;
};

export function RiverApp({ store, search, onSearch, account, intro, footer, empty, userId = '', onLeft, menu }: Props) {
  const { family } = store;
  const wide = useWide();
  const index = useMemo(() => indexFamily(family), [family]);
  // Stories and photos don't move the water, so they aren't listed here.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const river = useMemo(() => layoutRiver(family), [family.person, family.union, family.parent, family.event, family.place]);
  const keys = useMemo(() => regionKeys(river), [river]);
  const map = useRef<MapHandle>(null);
  const [adding, setAdding] = useState<{ kind: AddKind; anchorId: string; title?: string; at?: string } | null>(null);
  const [liveYear, setLiveYear] = useState<number | null>(null);
  const { person: chosen = '', to = '', view } = search;
  const year = liveYear ?? search.year ?? null;
  const go = useCallback((patch: RiverSearch, replace = false) => onSearch(Object.fromEntries(Object.entries({ ...search, ...patch }).filter(([, value]) => value !== undefined)) as RiverSearch, replace), [search, onSearch]);

  const panel = search.panel ?? (to && chosen ? 'trace' : undefined);
  const picking = panel === 'trace' && !to;
  const relation = useMemo(() => (chosen && to && index.people.has(chosen) && index.people.has(to) ? relate(index, chosen, to) : null), [chosen, to, index]);

  const open = useCallback((id: string) => {
    setAdding(null);
    go({ person: id, to: undefined, panel: undefined });
  }, [go]);
  const choose = (id: string) => {
    if (picking && chosen && id !== chosen) return go({ to: id, panel: undefined });
    if (id === chosen && !panel) return go({ person: undefined });
    open(id);
  };
  const closePanel = () => {
    setAdding(null);
    if (panel) go({ panel: undefined, to: undefined });
    else if (chosen) go({ person: undefined });
    else go({ year: undefined });
  };

  // Bring people into view when they are chosen from a panel, a link, or a form.
  const seen = useRef('');
  useEffect(() => {
    const target = to ? `${chosen}>${to}` : chosen;
    if (!target || view === 'list' || !river.byId.has(to || chosen)) {
      if (!target) seen.current = '';
      return;
    }
    if (seen.current === target) return;
    const timer = setTimeout(() => {
      seen.current = target;
      if (relation && relation.path.length > 1) map.current?.showWay(relation.path);
      else map.current?.show(to || chosen);
    }, 60);
    return () => clearTimeout(timer);
  }, [chosen, to, river, view, relation]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const typing = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      if (event.key === 'Escape' && !document.querySelector('[role=menu]')) {
        closePanel();
        if (chosen && document.activeElement?.closest('[data-side]')) map.current?.show(chosen, true);
      }
      if (typing) return;
      if (event.key === '/') {
        event.preventDefault();
        go({ panel: 'find' });
      } else if (event.key === '+' || event.key === '=') map.current?.zoomBy(1.25);
      else if (event.key === '-') map.current?.zoomBy(0.8);
      else if (event.key === '0') map.current?.fit();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const added = (id: string) => {
    setAdding(null);
    go({ person: id, to: undefined, panel: undefined });
  };
  const onDry = (spot: DrySpot) => {
    if (!store.canEdit) return void toast(`${dryName(index, spot)} Nobody in the family has said yet.`);
    setAdding({ kind: 'parent', anchorId: spot.childId, title: dryName(index, spot), at: `dry:${spot.parentId}` });
    if (!wide) go({ person: spot.childId, panel: undefined, to: undefined });
  };
  const addForm = adding ? <AddForm key={`${adding.kind}${adding.anchorId}`} store={store} index={index} kind={adding.kind} anchorId={adding.anchorId} title={adding.title} onDone={added} onCancel={() => setAdding(null)} /> : null;

  const middle = Math.round((river.minYear + river.now) / 2);
  const startYear = Math.min(1931, Math.floor(river.now)) > river.minYear + 5 ? Math.min(1931, Math.floor(river.now)) : middle;
  const toggleYear = () => {
    setAdding(null);
    go(search.year === undefined ? { year: startYear, person: undefined, to: undefined, panel: undefined, view: undefined } : { year: undefined });
  };
  const yearOn = search.year !== undefined;
  useEffect(() => {
    // The line starts in view, wherever the reader has scrolled to.
    if (!yearOn) return;
    const timer = setTimeout(() => document.querySelector('[role=slider]')?.scrollIntoView({ block: 'center', inline: 'nearest' }), 80);
    return () => clearTimeout(timer);
  }, [yearOn]);

  const colors = (region: string) => {
    const fill = fillFor(keys, region);
    return fill.startsWith('url') ? 'repeating-linear-gradient(45deg,#fff 0 3px,#8a918e 3px 4px)' : fill;
  };
  const personReady = index.people.has(chosen);
  let side: ReactNode = null;
  if (addForm && !wide) side = <div className='p-5'>{addForm}</div>;
  else if (panel === 'find') side = <FindPanel index={index} onOpen={open} />;
  else if (panel === 'trace') side = <TracePanel index={index} from={chosen} to={to} me={store.mode === 'sample' ? '' : store.me} onFrom={(id) => go({ person: id, panel: 'trace', to: undefined })} onTo={(id) => go({ to: id, panel: undefined })} onAgain={() => go({ to: undefined, panel: 'trace' })} onOpen={open} />;
  else if (panel === 'history') side = <HistoryPanel store={store} />;
  else if (panel === 'places') side = <PlacesPanel store={store} colors={colors} />;
  else if (panel === 'name') side = <NamePanel store={store} />;
  else if (panel === 'same') side = <DuplicatesPanel store={store} index={index} onOpen={open} />;
  else if (panel === 'files') side = <FilesPanel store={store} />;
  else if (panel === 'relatives' && store.mode === 'server') side = <RelativesPanel store={store} index={index} userId={userId} onLeft={() => onLeft?.()} />;
  else if (panel === 'ask' && store.mode === 'server') side = <AskPanel store={store} personId={chosen} onOpen={open} />;
  else if (personReady) {
    side = (
      <PersonPanel
        key={chosen}
        store={store}
        index={index}
        id={chosen}
        phone={!wide}
        onOpen={open}
        onClosed={() => go({ person: undefined })}
        onTrace={() => go({ panel: 'trace', to: undefined })}
        onAsk={() => go({ panel: 'ask' })}
        onAdded={added}
      />
    );
  } else if (year !== null) side = <YearPanel index={index} river={river} year={year} onYear={(next) => go({ year: next }, true)} onOpen={open} />;

  const names: Partial<Record<Panel, string>> = { find: 'Find', trace: 'Trace the way', history: 'History', relatives: 'Relatives', ask: 'Ask', places: 'Places and colors', name: 'Name', same: 'Same person twice?', files: 'Import and export' };
  const sideName = panel ? names[panel] : personReady ? fullName(index.people.get(chosen)) : 'Year line';
  const someone = index.people.size > 0;
  const tool = (label: string, on: boolean, press: () => void, more?: string) => (
    <Button key={label} variant='ghost' className={`px-3 max-md:h-12 max-md:flex-1 max-md:px-1 ${more ?? ''}`} aria-pressed={on} disabled={!someone && label !== 'More'} onClick={press}>
      {label}
    </Button>
  );
  const toggle = (name: Panel) => () => go(panel === name ? { panel: undefined } : { panel: name, to: undefined });
  const tools = (
    <>
      {tool(view === 'list' ? 'River' : 'List', false, () => go({ view: view === 'list' ? undefined : 'list' }))}
      {tool('Find', panel === 'find', toggle('find'))}
      {tool('Year line', search.year !== undefined, toggleYear)}
      {tool('Trace', panel === 'trace', () => go(panel === 'trace' ? { panel: undefined, to: undefined } : { panel: 'trace', to: undefined }), 'max-md:hidden')}
      {config.features.poster ? tool('Print', panel === 'print', toggle('print')) : null}
      {store.mode === 'server' && store.role !== 'reader' ? (
        <>
          {config.features.ask ? tool('Ask', panel === 'ask', toggle('ask'), 'max-lg:hidden') : null}
          {tool('Relatives', panel === 'relatives', toggle('relatives'), 'max-lg:hidden')}
        </>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant='ghost' className='px-3 max-md:h-12 max-md:flex-1 max-md:px-1'>
            More
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-60'>
          <DropdownMenuItem className='md:hidden' onSelect={() => go({ panel: 'trace', to: undefined })}>
            Trace 2 people
          </DropdownMenuItem>
          {store.mode === 'server' && store.role !== 'reader' ? (
            <>
              {config.features.ask ? <DropdownMenuItem onSelect={() => go({ panel: 'ask', to: undefined })}>Ask a relative</DropdownMenuItem> : null}
              <DropdownMenuItem onSelect={() => go({ panel: 'relatives', to: undefined })}>Relatives and links</DropdownMenuItem>
            </>
          ) : null}
          {store.canEdit ? (
            <>
              <DropdownMenuItem onSelect={() => go({ panel: 'history', to: undefined })}>History</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => go({ panel: 'same', to: undefined })}>Same person twice?</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => go({ panel: 'places', to: undefined })}>Places and colors</DropdownMenuItem>
              {store.role === 'keeper' ? <DropdownMenuItem onSelect={() => go({ panel: 'name', to: undefined })}>Name of this river</DropdownMenuItem> : null}
            </>
          ) : null}
          {config.features.gedcom ? <DropdownMenuItem onSelect={() => go({ panel: 'files', to: undefined })}>Import and export</DropdownMenuItem> : null}
          {menu}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <a href='https://layerwise.app' target='_blank' rel='noopener'>
              Powered by Layerwise
            </a>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );

  return (
    <div className='flex h-dvh flex-col overflow-hidden print:hidden'>
      <header className='flex h-14 shrink-0 items-center gap-4 border-b border-border pr-3 pl-4'>
        <Wordmark />
        <nav aria-label='River tools' className='ml-3 flex items-center gap-0.5 max-md:hidden'>
          {tools}
        </nav>
        <div className='ml-auto flex items-center gap-2'>{account}</div>
      </header>
      {store.offline ? (
        <p role='status' className='border-b border-border bg-[#f8e9c8] px-4 py-2 text-sm'>
          No connection right now. You see the river as it was, and changes can't be saved.
        </p>
      ) : null}
      <div className='relative flex min-h-0 flex-1 flex-col md:flex-row'>
        <main className='relative min-h-0 min-w-0 flex-1'>
          {!someone && empty ? (
            empty
          ) : view === 'list' ? (
            <ListView store={store} index={index} chosen={chosen} onOpen={open} onAdded={added} />
          ) : (
            <>
              <RiverMap
                ref={map}
                index={index}
                river={river}
                chosen={personReady ? chosen : ''}
                relation={relation}
                picking={picking}
                year={year}
                onYear={(next, done) => {
                  setLiveYear(done ? null : next);
                  if (done) go({ year: next }, true);
                }}
                onChoose={choose}
                onDry={onDry}
                title={
                  <>
                    <h1 className='font-heading text-[2.375rem] leading-[1.02] text-balance md:text-[2.625rem]'>{family.name.replaceAll('-', '-\u2060')}</h1>
                    <div className='mt-3 text-[0.9375rem] leading-relaxed'>{intro}</div>
                    <MapKey keys={keys} river={river} colors={colors} className='mt-4 md:hidden' />
                  </>
                }
                shortTitle={
                  <>
                    <h1 className='font-heading text-[1.625rem] leading-tight'>{family.name.replaceAll('-', '-\u2060')}</h1>
                    <MapKey keys={keys} river={river} colors={colors} className='mt-1.5 md:hidden' />
                  </>
                }
                footer={footer}
                onAdd={store.canEdit && index.people.get(chosen)?.given !== LIVING_NAME && wide ? (kind) => setAdding({ kind, anchorId: chosen }) : undefined}
                popover={addForm && wide ? <div className='border border-border bg-background p-5'>{addForm}</div> : undefined}
                popoverAt={adding?.at ?? adding?.anchorId}
                inset={side && wide ? 408 : 0}
                below={Boolean(side) && !wide}
              />
              {side ? null : (
                <div className='absolute right-3 bottom-3 z-10 flex border border-border bg-background md:hidden'>
                  <ZoomButtons map={map} />
                </div>
              )}
            </>
          )}
        </main>
        {side ? (
          <aside aria-label={sideName ? `Details: ${sideName}` : 'Details'} data-side='' tabIndex={-1} className={`flex outline-none ${personReady && !panel && portraitOf(index, chosen) ? 'h-[66%]' : 'h-[58%]'} shrink-0 flex-col border-t border-border bg-background max-md:relative md:h-full md:w-[25.5rem] md:border-t-0 md:border-l ${view === 'list' || !river.bands.length ? 'md:relative' : 'md:absolute md:inset-y-0 md:right-0 md:z-20'}`}>
            <div className='flex h-11 shrink-0 items-center justify-between gap-3 border-b border-rule pl-5'>
              <span className='truncate text-[0.8125rem] text-muted-foreground'>{sideName}</span>
              <Button variant='ghost' className='h-full px-4 text-[0.8125rem] focus-visible:-outline-offset-3' onClick={closePanel}>
                Close
              </Button>
            </div>
            <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain' key={`${panel}${chosen}${to}`}>
              <Suspense fallback={<div className='pt-6'><Waiting>Opening…</Waiting></div>}>{side}</Suspense>
            </div>
          </aside>
        ) : null}
        {panel === 'print' && someone ? (
          <Suspense fallback={<div className='absolute inset-0 z-30 bg-background p-6'><Waiting>Opening the print room…</Waiting></div>}>
            <PrintView store={store} index={index} chosen={personReady ? chosen : ''} onClose={() => go({ panel: undefined })} />
          </Suspense>
        ) : null}
      </div>
      {view === 'list' || !someone ? null : (
        <div className='flex h-10 shrink-0 items-center justify-between border-t border-border pl-4 max-md:hidden'>
          <MapKey keys={keys} river={river} colors={colors} />
          <div className='flex h-full border-l border-border'>
            <ZoomButtons map={map} />
          </div>
        </div>
      )}
      <nav aria-label='River tools' className='flex shrink-0 border-t border-border bg-background md:hidden'>
        {tools}
      </nav>
    </div>
  );
}

function ZoomButtons({ map }: { map: React.RefObject<MapHandle | null> }) {
  const style = 'grid min-w-10 place-items-center px-3 max-md:h-10 text-lg leading-none hover:bg-accent focus-visible:outline-offset-[-3px]';
  return (
    <>
      <button type='button' className={style} aria-label='Zoom out' onClick={() => map.current?.zoomBy(0.8)}>
        −
      </button>
      <button type='button' className={`${style} border-x border-border text-sm font-medium`} onClick={() => map.current?.fit()}>
        Whole river
      </button>
      <button type='button' className={style} aria-label='Zoom in' onClick={() => map.current?.zoomBy(1.25)}>
        +
      </button>
    </>
  );
}

function MapKey({ keys, river, colors, className = '' }: { keys: ReturnType<typeof regionKeys>; river: River; colors: (region: string) => string; className?: string }) {
  const known = new Set(keys.map((key) => key.region));
  const others = river.bands.some((band) => band.regions.some((item) => item.region && !known.has(item.region)));
  const unknown = river.bands.some((band) => !band.dry && band.regions.some((item) => !item.region));
  const byName = river.colorBy === 'surname';
  const items = [...keys.map((key) => [key.region, colors(key.region)]), ...(others ? [[byName ? 'Other surnames' : 'Elsewhere', colors('?')]] : []), ...(unknown ? [[byName ? 'No surname' : 'Place not known', '#fff']] : [])];
  return (
    <ul aria-label='Colors on the river' className={`flex flex-wrap gap-x-4 gap-y-1.5 text-[0.8125rem] ${className}`}>
      {byName && keys.length ? <li className='text-muted-foreground'>Colored by surname until more places are known</li> : null}
      {items.map(([name, color]) => (
        <li key={name} className='flex items-center gap-1.5 whitespace-nowrap'>
          <span aria-hidden='true' className='h-3 w-6 border border-border' style={{ background: color }} />
          {name}
        </li>
      ))}
    </ul>
  );
}

function TracePanel({ index, from, to, me, onFrom, onTo, onAgain, onOpen }: { index: Index; from: string; to: string; me: string; onFrom: (id: string) => void; onTo: (id: string) => void; onAgain: () => void; onOpen: (id: string) => void }) {
  if (!index.people.has(from)) {
    return (
      <>
        <PanelTitle note='Choose 2 people, on the river or here, and see how they are related.'>Trace the way</PanelTitle>
        <div className='px-5 pb-6'>
          <PersonPicker index={index} label='From' onPick={onFrom} />
        </div>
      </>
    );
  }
  if (!to || !index.people.has(to)) {
    return (
      <>
        <PanelTitle note='Choose the second person on the river, or find them here.'>From {fullName(index.people.get(from))} to…</PanelTitle>
        <div className='px-5 pb-6'>
          <PersonPicker key={from} index={index} label='To' exclude={new Set([from])} onPick={onTo} autoFocus />
        </div>
      </>
    );
  }
  const relation = relate(index, from, to);
  return (
    <div role='status'>
      <div className='px-5 pt-5 pb-5'>
        <h2 className='font-heading text-[2rem] leading-[1.12] text-balance'>{relationSentence(index, from, to, me || undefined)}</h2>
        {relation?.shared.length ? <p className='mt-3 text-[0.9375rem]'>Their streams meet in {relation.shared.map((id) => fullName(index.people.get(id))).join(' and ')}.</p> : null}
        {relation ? null : <p className='mt-3 text-[0.9375rem]'>Someone between {firstName(index.people.get(from))} and {firstName(index.people.get(to))} is still missing from the river.</p>}
      </div>
      {relation && relation.trail.length > 1 ? (
        <ol className='border-t border-border'>
          {relation.trail.map((text, n) => (
            <li key={text} className='border-b border-rule px-5 py-3 text-[0.9375rem]'>
              <button type='button' className='link text-left' onClick={() => onOpen(relation.path[n + 1]!)}>
                {text}
              </button>
            </li>
          ))}
        </ol>
      ) : null}
      <div className='flex flex-wrap gap-2 px-5 py-5'>
        <Button size='sm' variant='secondary' onClick={onAgain}>
          Choose someone else
        </Button>
        <Button size='sm' variant='outline' onClick={() => onOpen(to)}>
          Open {firstName(index.people.get(to))}
        </Button>
      </div>
    </div>
  );
}
