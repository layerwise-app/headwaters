// The smaller panels beside the river: finding, the year, and what changed.

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { config } from '~/config';
import { editOp, type Clash } from '~/domain/changes';
import { findDuplicates, joinOps, notSameOps, type Duplicate } from '~/domain/duplicates';
import { birthText, deathText, fullName, lifespan, placeInYear, type Index } from '~/domain/family';
import { formatDate, sortByDate } from '~/domain/dates';
import type { River } from '~/domain/layout';
import type { Change, Op } from '~/domain/types';
import { PersonPicker, SaveNotes, useSaver } from './forms';
import { aliveIn, ageIn, maybeGone } from './RiverMap';
import type { Store } from './store';

export function PanelTitle({ children, note }: { children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <header className='px-5 pt-5 pb-4'>
      <h2 className='font-heading text-[1.75rem] leading-tight'>{children}</h2>
      {note ? <p className='mt-2 text-[0.9375rem] leading-relaxed'>{note}</p> : null}
    </header>
  );
}

export function FindPanel({ index, onOpen }: { index: Index; onOpen: (id: string) => void }) {
  return (
    <>
      <PanelTitle>Find someone</PanelTitle>
      <div className='px-5 pb-6'>
        <PersonPicker index={index} label='Name, year, or place' onPick={onOpen} autoFocus />
      </div>
    </>
  );
}

export function YearPanel({ index, river, year, onYear, onOpen }: { index: Index; river: River; year: number; onYear: (year: number) => void; onOpen: (id: string) => void }) {
  const groups = useMemo(() => {
    const map = new Map<string, { id: string; age: string; maybe: boolean }[]>();
    for (const id of aliveIn(index, river, year)) {
      const place = placeInYear(index, id, year)?.name || 'Place not known';
      const list = map.get(place) ?? [];
      list.push({ id, age: ageIn(index, id, year), maybe: maybeGone(index, river, id, year) });
      map.set(place, list);
    }
    for (const list of map.values()) list.sort((a, b) => sortByDate(birthText(index, a.id), birthText(index, b.id)));
    return [...map].sort((a, b) => Number(a[0] === 'Place not known') - Number(b[0] === 'Place not known') || b[1].length - a[1].length);
  }, [index, river, year]);
  const everyone = groups.flatMap(([, list]) => list);
  const unsure = everyone.filter((item) => item.maybe).length;
  const count = everyone.length - unsure;
  return (
    <>
      <header className='px-5 pt-5 pb-4'>
        <h2 className='font-heading text-[2.75rem] leading-none tabular-nums'>{year}</h2>
        <p className='mt-2 text-[0.9375rem]' role='status'>
          {count} {count === 1 ? 'person' : 'people'} alive{unsure ? `, and ${unsure} who may have been` : ''}. Drag the red line, or use the arrow keys on it.
        </p>
        <div className='mt-3 flex gap-2'>
          {[-10, -1, 1, 10].map((step) => (
            <Button key={step} size='sm' variant='outline' aria-label={`${Math.abs(step)} ${Math.abs(step) === 1 ? 'year' : 'years'} ${step < 0 ? 'earlier' : 'later'}`} onClick={() => onYear(Math.min(Math.floor(river.now), Math.max(Math.ceil(river.minYear), year + step)))}>
              {step > 0 ? `+${step}` : `−${-step}`}
            </Button>
          ))}
        </div>
      </header>
      {groups.map(([place, list]) => (
        <section key={place} className='border-t border-border px-5 py-4'>
          <h3 className='font-heading text-xl leading-tight'>{place}</h3>
          <ul className='mt-2 grid gap-1'>
            {list.map(({ id, age, maybe }) => (
              <li key={id} className='flex items-baseline justify-between gap-3 text-[0.9375rem]'>
                <button type='button' className='link text-left' onClick={() => onOpen(id)}>
                  {fullName(index.people.get(id))}
                </button>
                <span className='tabular-nums'>{maybe ? `${age}, if still alive` : age || 'age not known'}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {groups.length ? null : <p className='px-5 pb-6 text-[0.9375rem]'>Nobody on this river was alive yet, as far as anyone knows.</p>}
    </>
  );
}

const time = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const LABELS: Record<string, string> = { given: 'first names', surname: 'surname', birthSurname: 'surname at birth', nickname: 'nickname', nativeName: 'own name', note: 'note', date: 'date', placeId: 'place', sourceId: 'source', kind: 'kind', start: 'start', end: 'end', title: 'title', body: 'story', teller: 'teller', people: 'people', caption: 'caption', alt: 'description', region: 'map group', name: 'name', sex: 'sex', shown: 'shown on links', personId: 'person' };

/** "date: about 1890, was empty" for the fields a change touched. */
function changedFields(store: Store, ops: Op[]): string[] {
  const words = (field: string, value: unknown) => {
    const text = String(value ?? '');
    if (!text) return 'empty';
    if (field === 'placeId') return store.family.place.find((row) => row.id === text)?.name ?? 'a place';
    if (field === 'sourceId') return store.family.source.find((row) => row.id === text)?.title ?? 'a source';
    if (field === 'personId') return fullName(store.family.person.find((row) => row.id === text));
    if (field === 'people') return `${text.split(' ').length} people`;
    return text === 'true' ? 'yes' : text === 'false' ? 'no' : text.length > 60 ? `“${text.slice(0, 60)}…”` : `“${text}”`;
  };
  return ops
    .filter((op) => op.set && op.was && op.table !== 'mark')
    .flatMap((op) => Object.keys(op.set!).filter((field) => LABELS[field]).map((field) => `${LABELS[field]}: ${words(field, op.set![field])}, was ${words(field, op.was![field])}`))
    .slice(0, 5);
}

export function HistoryPanel({ store }: { store: Store }) {
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [error, setError] = useState('');
  const [held, setHeld] = useState<{ id: string; clashes: Clash[] } | null>(null);
  const [busy, setBusy] = useState('');
  const load = () =>
    store.loadChanges().then(
      (list) => {
        setChanges(list);
        setError('');
      },
      () => setError('The history could not be loaded.')
    );
  useEffect(() => {
    void load();
    // Runs again whenever the family changes.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [store.family]);
  const undo = async (change: Change, rest = false) => {
    setBusy(change.id);
    const reply = await store.undo(change.id, rest);
    setBusy('');
    if (reply.ok) {
      setHeld(null);
      toast('Undone');
      void load();
    } else if (reply.clashes?.length) setHeld({ id: change.id, clashes: reply.clashes });
    else toast(reply.message);
  };
  return (
    <>
      <PanelTitle note='Every change stays here, with who made it and what was there before.'>History</PanelTitle>
      {error ? (
        <div className='px-5 pb-6 text-[0.9375rem]' role='alert'>
          <p>{error}</p>
          <Button size='sm' variant='outline' className='mt-3' onClick={() => void load()}>
            Try again
          </Button>
        </div>
      ) : changes === null ? (
        <Waiting>Loading the history…</Waiting>
      ) : changes.length ? (
        <ol>
          {changes.map((change) => (
            <li key={change.id} className='border-t border-rule px-5 py-4 text-[0.9375rem]'>
              <div className='flex items-start justify-between gap-4'>
                <p className={change.undone ? 'text-muted-foreground line-through' : ''}>{change.summary}</p>
                {store.canEdit && change.ops.length && !change.undone ? (
                  <Button size='xs' variant='outline' disabled={busy === change.id} aria-label={`Undo: ${change.summary}`} onClick={() => void undo(change)}>
                    Undo
                  </Button>
                ) : change.undone ? (
                  <span className='text-[0.8125rem]'>Undone</span>
                ) : null}
              </div>
              {changedFields(store, change.ops).map((text) => (
                <p key={text} className='field-note mt-1 break-words'>
                  {text}
                </p>
              ))}
              <p className='field-note mt-1'>
                {change.byName}, {time.format(change.at)}
              </p>
              {held?.id === change.id ? (
                <div role='alert' className='mt-3 grid gap-2 border border-border bg-[#f8e9c8] p-3 text-sm'>
                  <p>
                    {held.clashes.length} {held.clashes.length === 1 ? 'part has' : 'parts have'} been changed or built on since. That work stays. The rest can still be undone.
                  </p>
                  <div className='flex gap-2'>
                    <Button size='sm' variant='outline' onClick={() => void undo(change, true)}>
                      Undo the rest
                    </Button>
                    <Button size='sm' variant='ghost' onClick={() => setHeld(null)}>
                      Leave it
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className='px-5 pb-6 text-[0.9375rem]'>Nothing has changed yet. Add someone and it shows up here.</p>
      )}
    </>
  );
}

export function Waiting({ children }: { children: React.ReactNode }) {
  return (
    <p role='status' className='px-5 pb-6 text-[0.9375rem] text-muted-foreground'>
      {children}
    </p>
  );
}

export function DuplicatesPanel({ store, index, onOpen }: { store: Store; index: Index; onOpen: (id: string) => void }) {
  const pairs = useMemo(() => findDuplicates(store.family), [store.family]);
  const [first, setFirst] = useState('');
  const [chosen, setChosen] = useState<Pick<Duplicate, 'a' | 'b'> | null>(null);
  const [byHand, setByHand] = useState(false);
  if (chosen && index.people.has(chosen.a) && index.people.has(chosen.b)) {
    return <JoinPreview store={store} index={index} a={chosen.a} b={chosen.b} onBack={() => setChosen(null)} onDone={(id) => onOpen(id)} />;
  }
  return (
    <>
      <PanelTitle note='When 2 relatives add the same person, join them here. You see the result first.'>Same person twice?</PanelTitle>
      {pairs.length ? (
        <ul>
          {pairs.map((pair) => (
            <li key={`${pair.a}${pair.b}`} className='border-t border-rule px-5 py-4 text-[0.9375rem]'>
              {[pair.a, pair.b].map((id) => (
                <p key={id} className='flex justify-between gap-3'>
                  <span className='font-heading text-lg leading-snug'>{fullName(index.people.get(id))}</span>
                  <span className='tabular-nums'>{lifespan(index, id)}</span>
                </p>
              ))}
              <p className='field-note mt-1'>{pair.why.join(', ')}</p>
              <div className='mt-3 flex gap-2'>
                <Button size='sm' variant='secondary' onClick={() => setChosen(pair)}>
                  Preview joining
                </Button>
                <NotSame store={store} index={index} pair={pair} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className='border-t border-rule px-5 py-4 text-[0.9375rem]'>Nobody on this river looks like the same person twice.</p>
      )}
      <div className='border-t border-border px-5 py-5'>
        {byHand ? (
          <PersonPicker key={first} index={index} label={first ? `Who is the same person as ${fullName(index.people.get(first))}?` : 'Choose the first of the 2'} exclude={new Set([first])} autoFocus onPick={(id) => (first ? setChosen({ a: first, b: id }) : setFirst(id))} />
        ) : (
          <Button size='sm' variant='outline' onClick={() => setByHand(true)}>
            Choose 2 people yourself
          </Button>
        )}
      </div>
    </>
  );
}
function NotSame({ store, index, pair }: { store: Store; index: Index; pair: Pick<Duplicate, 'a' | 'b'> }) {
  const saver = useSaver(store);
  const a = index.people.get(pair.a);
  const b = index.people.get(pair.b);
  if (!a || !b) return null;
  return (
    <Button size='sm' variant='ghost' disabled={saver.busy} onClick={() => void saver.submit(notSameOps(a, b), `Marked ${fullName(a)} and ${fullName(b)} as different people`)}>
      Different people
    </Button>
  );
}
function JoinPreview({ store, index, a, b, onBack, onDone }: { store: Store; index: Index; a: string; b: string; onBack: () => void; onDone: (id: string) => void }) {
  const saver = useSaver(store);
  const [keep, setKeep] = useState(a);
  const drop = keep === a ? b : a;
  const ops = useMemo(() => joinOps(store.family, keep, drop), [store.family, keep, drop]);
  const rows: [string, (id: string) => string][] = [
    ['Name', (id) => fullName(index.people.get(id))],
    ['Own name', (id) => index.people.get(id)?.nativeName ?? ''],
    ['Born', (id) => formatDate(birthText(index, id))],
    ['Died', (id) => formatDate(deathText(index, id))],
    ['Parents', (id) => (index.parentsOf.get(id) ?? []).map((link) => fullName(index.people.get(link.parentId))).join(', ')],
    ['Children', (id) => (index.childrenOf.get(id) ?? []).map((link) => fullName(index.people.get(link.childId))).join(', ')],
    ['Events', (id) => String(index.eventsOf.get(id)?.length ?? 0)],
    ['Stories', (id) => String(index.storiesOf.get(id)?.length ?? 0)],
    ['Photos', (id) => String(index.marksOf.get(id)?.length ?? 0)]
  ];
  return (
    <>
      <PanelTitle note='The one you keep gets every event, link, story, and photo of the other. Where they differ, both dates stay.'>Join into 1 person</PanelTitle>
      <div className='overflow-x-auto px-5'>
        <table className='w-full border-collapse text-left text-sm'>
          <thead>
            <tr className='border-b border-border align-bottom'>
              <th scope='col' className='py-2'>
                <span className='sr-only'>Detail</span>
              </th>
              {[a, b].map((id, n) => (
                <th key={id} className='py-2 pr-2 font-medium'>
                  <label className='flex items-center gap-2'>
                    <input type='radio' name='keep' className='size-4 accent-foreground' checked={keep === id} onChange={() => setKeep(id)} />
                    {keep === id ? 'Keep this one' : `Join number ${n + 1} into it`}
                  </label>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, value]) => (
              <tr key={name} className='border-b border-rule align-top'>
                <th scope='row' className='py-2 pr-3 font-normal text-muted-foreground'>
                  {name}
                </th>
                {[a, b].map((id) => (
                  <td key={id} className={`py-2 pr-2 ${value(a) !== value(b) && value(id) ? 'font-medium' : ''}`}>
                    {value(id) || '–'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className='grid gap-4 px-5 py-5'>
        <SaveNotes saver={saver} family={store.family} />
        <div className='flex gap-2'>
          <Button disabled={saver.busy} onClick={() => void saver.submit(ops, `Joined 2 records of ${fullName(index.people.get(keep))}`, () => onDone(keep))}>
            {saver.busy ? 'Joining…' : 'Join them'}
          </Button>
          <Button variant='ghost' onClick={onBack}>
            Back
          </Button>
        </div>
      </div>
    </>
  );
}

export function PlacesPanel({ store, colors }: { store: Store; colors: (region: string) => string }) {
  const saver = useSaver(store);
  const [values, setValues] = useState<Record<string, string>>({});
  const places = [...store.family.place].sort((a, b) => a.region.localeCompare(b.region) || a.name.localeCompare(b.name));
  return (
    <>
      <PanelTitle note='Places in the same group share 1 color on the river. The 5 biggest groups get a color of their own, and the rest are hatched.'>Places and colors</PanelTitle>
      <form
        className='grid gap-5 px-5 pb-6'
        onSubmit={(event) => {
          event.preventDefault();
          const ops = places.map((place) => (values[place.id] === undefined ? null : editOp('place', place, { region: values[place.id]!.trim() }))).filter((op) => op !== null);
          void saver.submit(ops, `Grouped ${ops.length} ${ops.length === 1 ? 'place' : 'places'} on the map`, () => setValues({}));
        }}
      >
        {places.length ? (
          <ul className='grid gap-3'>
            {places.map((place) => (
              <li key={place.id} className='grid grid-cols-[1.5rem_1fr_9rem] items-center gap-3 text-[0.9375rem]'>
                <span aria-hidden='true' className='h-3.5 border border-border' style={{ background: colors(place.region || place.name) }} />
                <span>{place.name}</span>
                <Input aria-label={`Group for ${place.name}`} value={values[place.id] ?? place.region} placeholder={place.name.split(',')[0]} onChange={(event) => setValues({ ...values, [place.id]: event.target.value })} />
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-[0.9375rem]'>No places yet. They come in with births, moves, and work.</p>
        )}
        <SaveNotes saver={saver} family={store.family} />
        {places.length ? (
          <Button type='submit' className='justify-self-start' disabled={saver.busy || !Object.keys(values).length}>
            Save groups
          </Button>
        ) : null}
      </form>
    </>
  );
}

export function NamePanel({ store }: { store: Store }) {
  const [name, setName] = useState(store.family.name);
  const [error, setError] = useState('');
  return (
    <>
      <PanelTitle>Name of this river</PanelTitle>
      <form
        className='grid gap-4 px-5 pb-6'
        onSubmit={async (event) => {
          event.preventDefault();
          if (!name.trim()) return setError('Give the family a name.');
          const reply = await store.rename(name.trim());
          if (reply.ok) toast('Name saved');
          setError(reply.ok ? '' : reply.message);
        }}
      >
        <Input aria-label='Name of this river' value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
        {error ? <p role='alert' className='border-l-4 border-line pl-3 text-sm'>{error}</p> : null}
        <Button type='submit' className='justify-self-start'>
          Save the name
        </Button>
        {store.mode === 'local' && config.features.accounts ? <p className='field-note'>This family is kept in this browser only. Create an account to keep it safe and share it.</p> : null}
      </form>
    </>
  );
}
