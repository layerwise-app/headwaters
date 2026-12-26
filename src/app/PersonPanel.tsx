import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '~/components/ui/button';
import { config } from '~/config';
import type { AddKind } from '~/domain/add';
import { contradicts, formatAge, formatDate, ageAt } from '~/domain/dates';
import { birthText, firstName, fullName, lifespan, partnerIn, sortedEvents, type Index } from '~/domain/family';
import { findGaps } from '~/domain/gaps';
import { relationSentence } from '~/domain/kin';
import { faceCrop, portraitOf, yearText } from '~/domain/portrait';
import { LIVING_NAME } from '~/domain/privacy';
import type { EventKind, FamilyEvent, ParentKind, ParentLink, Mark, Photo, Story, Union } from '~/domain/types';
import { AddForm } from './AddForm';
import { reducedMotion } from './motion';
import { EVENT_NAMES, EventForm, LinkForm, NamesForm, PhotoForm, StoryForm } from './PersonForms';
import type { Store } from './store';

const PARENT_WORDS: Record<ParentKind, string> = { birth: '', adoptive: 'by adoption', step: 'step', foster: 'foster', unknown: 'not sure how' };
type Open =
  | { form: 'names' }
  | { form: 'event'; event?: FamilyEvent; kind?: EventKind }
  | { form: 'link'; link?: ParentLink; union?: Union }
  | { form: 'story'; story?: Story }
  | { form: 'photo'; photo?: Photo }
  | { form: 'add'; kind: AddKind }
  | null;

export function PersonPanel({ store, index, id, phone = false, onOpen, onClosed, onTrace, onAsk, onAdded }: { store: Store; index: Index; id: string; phone?: boolean; onOpen: (id: string) => void; onClosed: () => void; onTrace: () => void; onAsk: (personId: string) => void; onAdded: (id: string) => void }) {
  const person = index.people.get(id);
  const [open, setOpen] = useState<Open>(null);
  const [lost, setLost] = useState('');
  const gallery = useRef<HTMLDivElement>(null);
  const gaps = useMemo(() => (store.canEdit ? findGaps(store.family).filter((gap) => gap.personId === id).slice(0, 4) : []), [store.canEdit, store.family, id]);
  if (!person) return <p className='p-5 text-sm'>This person isn't on the river any more.</p>;
  if (person.given === LIVING_NAME && !person.surname && (store.mode === 'sample' || !store.canEdit)) {
    return (
      <div className='p-5'>
        <h2 className='font-heading text-3xl leading-tight'>Living</h2>
        <p className='mt-3 text-[0.9375rem] leading-relaxed'>Someone alive today. Their name, dates, places, photos, and stories stay with the family until they agree to show them.</p>
      </div>
    );
  }
  const close = () => setOpen(null);
  const can = store.canEdit;
  const events = sortedEvents(index, id);
  const parents = index.parentsOf.get(id) ?? [];
  const unions = index.unionsOf.get(id) ?? [];
  const children = [...(index.childrenOf.get(id) ?? [])];
  const marks = index.marksOf.get(id) ?? [];
  const photos = config.features.photos ? marks.map((mark) => index.photos.get(mark.photoId)).filter((photo): photo is Photo => Boolean(photo)) : [];
  const stories = config.features.stories ? (index.storiesOf.get(id) ?? []) : [];
  const sources = [...new Set([...events, ...unions, ...parents].map((row) => row.sourceId).filter(Boolean))].map((key) => index.sources.get(key)).filter((source) => source !== undefined);
  const relation = store.me && store.me !== id && index.people.has(store.me) ? relationSentence(index, store.me, id, store.mode === 'sample' ? undefined : store.me) : '';
  const forms = { store, index, onClose: close };
  const portrait = config.features.photos ? portraitOf(index, id) : null;
  const face = portrait && portrait.photo.file !== lost ? portrait : null;
  const sensitive = person.birthSurname && person.birthSurname !== person.surname;

  // A phone shows the name, the face, and the family first, and what to do after.
  const late = Boolean(face && phone);
  const actions = (
    <div className={late ? 'mt-5 flex flex-wrap gap-2 border-t border-rule pt-4' : 'mt-4 flex flex-wrap gap-2'}>
      <Button size='sm' variant='secondary' onClick={onTrace}>
        Trace the way to…
      </Button>
      {can ? (
        <Button size='sm' variant='outline' aria-expanded={open?.form === 'names'} onClick={() => setOpen(open?.form === 'names' ? null : { form: 'names' })}>
          Change details
        </Button>
      ) : null}
      {store.mode !== 'reader' && store.mode !== 'sample' && store.me !== id ? (
        <Button size='sm' variant='ghost' onClick={() => store.setMe(id)}>
          This is me
        </Button>
      ) : null}
    </div>
  );
  const namesForm = open?.form === 'names' ? <NamesForm {...forms} key={id} person={person} onRemoved={onClosed} /> : null;

  return (
    <article aria-label={fullName(person)}>
      <header className={face ? 'flex items-start justify-between gap-4 px-5 pt-3 pb-3 md:gap-5 md:pt-5 md:pb-4' : 'px-5 pt-5 pb-4'}>
        <div className='min-w-0 flex-1'>
          <h2 className='font-heading text-[2rem] leading-[1.08] text-balance'>{fullName(person)}</h2>
          {person.nativeName && person.nativeName !== fullName(person) ? <p className='mt-1 font-heading text-xl italic'>{person.nativeName}</p> : null}
          <p className='mt-2 text-[0.9375rem]'>
            {[lifespan(index, id), person.nickname && `called ${person.nickname}`, sensitive && `${person.birthSurname} at birth`].filter(Boolean).join(', ') || 'Dates not known yet'}
          </p>
          {relation ? <p className='mt-2 text-[0.9375rem]'>{relation}</p> : null}
          {late ? null : actions}
        </div>
        {face ? (
          <Portrait
            store={store}
            index={index}
            {...face}
            onLost={() => setLost(face.photo.file)}
            onOpen={() => {
              const figure = gallery.current?.querySelector<HTMLElement>(`[data-photo="${CSS.escape(face.photo.id)}"]`);
              figure?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
              figure?.focus({ preventScroll: true });
            }}
          />
        ) : null}
      </header>
      {late ? null : namesForm}

      <Section title='Family'>
        <dl className='grid gap-3 max-md:gap-2.5 text-[0.9375rem]'>
          <Group name='Parents'>
            {parents.map((link) => (
              <Relative key={link.id} index={index} id={link.parentId} note={PARENT_WORDS[link.kind]} onOpen={onOpen} onEdit={can ? () => setOpen({ form: 'link', link }) : undefined} />
            ))}
            {parents.length ? null : <Empty>Not known yet</Empty>}
          </Group>
          {unions.length || can ? (
            <Group name={unions.length > 1 ? 'Partners' : 'Partner'}>
              {unions.map((union) => (
                <Relative key={union.id} index={index} id={partnerIn(union, id)} note={unionWords(index, union)} onOpen={onOpen} onEdit={can ? () => setOpen({ form: 'link', union }) : undefined} />
              ))}
              {unions.length ? null : <Empty>None recorded</Empty>}
            </Group>
          ) : null}
          {children.length ? (
            <Group name='Children'>
              {children.map((link) => (
                <Relative key={link.id} index={index} id={link.childId} note={PARENT_WORDS[link.kind]} onOpen={onOpen} onEdit={can ? () => setOpen({ form: 'link', link }) : undefined} />
              ))}
            </Group>
          ) : null}
        </dl>
        {can ? (
          <div className='mt-4 flex flex-wrap gap-2' role='group' aria-label='Add a relative'>
            {(['parent', 'partner', 'child', 'sibling'] as const).map((kind) => (
              <Button key={kind} size='sm' variant='outline' aria-expanded={open?.form === 'add' && open.kind === kind} onClick={() => setOpen(open?.form === 'add' && open.kind === kind ? null : { form: 'add', kind })}>
                + {kind[0]!.toUpperCase() + kind.slice(1)}
              </Button>
            ))}
          </div>
        ) : null}
        {late ? actions : null}
      </Section>
      {late ? namesForm : null}
      {open?.form === 'link' ? <LinkForm {...forms} key={open.link?.id ?? open.union?.id} link={open.link} union={open.union} /> : null}
      {open?.form === 'add' ? (
        <div className='border-t border-border bg-muted px-5 py-5'>
          <AddForm
            key={open.kind}
            store={store}
            index={index}
            kind={open.kind}
            anchorId={id}
            onCancel={close}
            onDone={(added) => {
              close();
              onAdded(added);
            }}
          />
        </div>
      ) : null}

      <Section title='Life' action={can ? <AddButton label='Add an event' open={open?.form === 'event' && !open.event} onClick={() => setOpen(open?.form === 'event' && !open.event ? null : { form: 'event', kind: birthText(index, id) ? 'residence' : 'birth' })} /> : null}>
        {events.length ? <Life index={index} id={id} events={events} onEdit={can ? (event) => setOpen({ form: 'event', event }) : undefined} /> : <Empty>Nothing recorded yet. A year is a good start.</Empty>}
        {person.note ? <p className='mt-4 border-l-2 border-border pl-3 text-[0.9375rem] leading-relaxed whitespace-pre-line'>{person.note}</p> : null}
      </Section>
      {open?.form === 'event' ? <EventForm {...forms} key={open.event?.id ?? 'new'} person={person} event={open.event} kind={open.kind} /> : null}

      {config.features.photos && (photos.length || can) ? (
        <Section title='Photos' action={can ? <AddButton label='Add a photo' open={open?.form === 'photo' && !open.photo} onClick={() => setOpen(open?.form === 'photo' && !open.photo ? null : { form: 'photo' })} /> : null}>
          {photos.length ? (
            <div ref={gallery} className='grid gap-6'>
              {photos.map((photo) => (
                <PhotoFigure key={photo.id} store={store} index={index} photo={photo} me={id} onOpen={onOpen} onEdit={can ? () => setOpen({ form: 'photo', photo }) : undefined} />
              ))}
            </div>
          ) : (
            <Empty>No photo of {firstName(person)} yet.</Empty>
          )}
        </Section>
      ) : null}
      {open?.form === 'photo' ? <PhotoForm {...forms} key={open.photo?.id ?? 'new'} photo={open.photo} personId={id} /> : null}

      {config.features.stories && (stories.length || can) ? (
        <Section title='Stories' action={can ? <AddButton label='Tell a story' open={open?.form === 'story' && !open.story} onClick={() => setOpen(open?.form === 'story' && !open.story ? null : { form: 'story' })} /> : null}>
          {stories.length ? (
            <div className='grid gap-7'>
              {stories.map((story) => (
                <StoryText key={story.id} story={story} onEdit={can ? () => setOpen({ form: 'story', story }) : undefined} />
              ))}
            </div>
          ) : (
            <Empty>Nobody has told one yet.</Empty>
          )}
        </Section>
      ) : null}
      {open?.form === 'story' ? <StoryForm {...forms} key={open.story?.id ?? 'new'} story={open.story} personId={id} /> : null}

      {sources.length ? (
        <Section title='Sources'>
          <ul className='grid gap-3 text-[0.9375rem]'>
            {sources.map((source) => (
              <li key={source.id}>
                {source.title}
                {source.detail ? <span className='field-note block'>{source.detail}</span> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {gaps.length ? (
        <Section title='Not known yet'>
          <ul className='grid gap-2 text-[0.9375rem]'>
            {gaps.map((gap) => (
              <li key={gap.key}>{gap.question}</li>
            ))}
          </ul>
          {config.features.ask && store.mode === 'server' ? (
            <Button size='sm' variant='outline' className='mt-3' onClick={() => onAsk(id)}>
              Ask a relative
            </Button>
          ) : null}
        </Section>
      ) : null}
      {store.loadAdder ? <Adder key={id} load={store.loadAdder} id={id} /> : null}
    </article>
  );
}

/** The person's face beside their name. The whole photo is further down. */
function Portrait({ store, index, photo, mark, onLost, onOpen }: { store: Store; index: Index; photo: Photo; mark: Mark; onLost: () => void; onOpen: () => void }) {
  const crop = faceCrop(photo, mark, index.marksIn.get(photo.id) ?? []);
  const year = yearText(photo.date);
  return (
    <figure className='w-[6.5rem] shrink-0 md:w-36'>
      <button type='button' className='relative block aspect-[4/5] w-full overflow-hidden border border-border bg-muted' onClick={onOpen}>
        <img
          src={store.photoUrl(photo)}
          alt={photo.alt || photo.caption || `A photo of ${fullName(index.people.get(mark.personId))}`}
          decoding='async'
          onError={onLost}
          className='absolute block h-auto max-w-none'
          style={{ width: `${100 / crop.width}%`, height: `${100 / crop.height}%`, left: `${(-crop.left / crop.width) * 100}%`, top: `${(-crop.top / crop.height) * 100}%` }}
        />
        <span className='sr-only'>. See the whole photo</span>
      </button>
      {year ? <figcaption className='mt-1 text-[0.8125rem] leading-snug text-muted-foreground'>{year}</figcaption> : null}
    </figure>
  );
}

const day = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
function Adder({ load, id }: { load: NonNullable<Store['loadAdder']>; id: string }) {
  const [adder, setAdder] = useState<{ byName: string; at: number } | null>(null);
  useEffect(() => {
    let stopped = false;
    load(id).then((found) => !stopped && setAdder(found), () => {});
    return () => {
      stopped = true;
    };
    // Who added someone never changes, so 1 question is enough.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return adder ? <p className='field-note border-t border-border px-5 py-4'>{`Added by ${adder.byName}, ${day.format(adder.at)}`}</p> : null;
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className='border-t border-border px-5 py-5 max-md:py-4'>
      <div className='mb-3 flex items-baseline justify-between gap-3 max-md:mb-2.5'>
        <h3 className='font-heading text-xl leading-none'>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className='text-[0.9375rem] text-muted-foreground'>{children}</p>;
}
function AddButton({ label, open, onClick }: { label: string; open: boolean; onClick: () => void }) {
  return (
    <button type='button' className='link text-sm' aria-expanded={open} onClick={onClick}>
      {label}
    </button>
  );
}
function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type='button' className='link shrink-0 self-baseline text-[0.8125rem] text-muted-foreground hover:text-foreground' aria-label={label} onClick={onClick}>
      Change
    </button>
  );
}
function Group({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className='grid grid-cols-[5.25rem_1fr] gap-x-3'>
      <dt className='text-muted-foreground'>{name}</dt>
      <dd className='grid gap-1.5'>{children}</dd>
    </div>
  );
}
function Relative({ index, id, note, onOpen, onEdit }: { index: Index; id: string; note: string; onOpen: (id: string) => void; onEdit?: () => void }) {
  const name = fullName(index.people.get(id));
  const hidden = name === LIVING_NAME;
  return (
    <div className='flex items-baseline justify-between gap-3'>
      <span>
        {index.people.has(id) ? (
          <button type='button' className='link text-left' onClick={() => onOpen(id)}>
            {name}
          </button>
        ) : (
          'Not known yet'
        )}
        {note && !hidden ? <span className='text-muted-foreground'>, {note}</span> : null}
      </span>
      {onEdit && !hidden ? <EditButton label={`Change the link with ${name}`} onClick={onEdit} /> : null}
    </div>
  );
}
function unionWords(index: Index, union: Union): string {
  const place = index.places.get(union.placeId)?.name;
  const start = formatDate(union.start);
  const verb = union.kind === 'married' ? 'married' : union.kind === 'partners' ? 'together from' : '';
  return [[start || union.kind === 'married' ? verb : '', start].filter(Boolean).join(' '), place ? `in ${place}` : '', union.end ? `until ${formatDate(union.end)}` : ''].filter(Boolean).join(' ');
}

function Life({ index, id, events, onEdit }: { index: Index; id: string; events: FamilyEvent[]; onEdit?: (event: FamilyEvent) => void }) {
  const born = birthText(index, id);
  const births = events.filter((event) => event.kind === 'birth');
  const deaths = events.filter((event) => event.kind === 'death');
  const split = (list: FamilyEvent[]) => list.length > 1 && list.some((event) => contradicts(list[0]!.date, event.date));
  return (
    <ol className='grid gap-3'>
      {events.map((event) => {
        const disagree = (event.kind === 'birth' && split(births)) || (event.kind === 'death' && split(deaths));
        const place = index.places.get(event.placeId);
        const source = index.sources.get(event.sourceId);
        const age = event.kind !== 'birth' && event.date && born ? ageAt(born, event.date) : null;
        return (
          <li key={event.id} className='grid grid-cols-[5.25rem_1fr_auto] gap-x-3 text-[0.9375rem]'>
            <span className='text-muted-foreground'>{EVENT_NAMES[event.kind]}</span>
            <span>
              {formatDate(event.date) || (event.kind === 'death' ? 'Date not known' : '')}
              {place ? `${event.date ? ', ' : ''}${place.name}` : ''}
              {event.note ? <span className='block'>{event.note}</span> : null}
              {age && age.min >= 0 ? <span className='field-note block'>Age {formatAge(age)}</span> : null}
              {disagree ? (
                <span className='mt-1 block w-fit bg-[#f8e9c8] px-1.5 text-[0.8125rem]'>
                  Sources disagree. This one: {source?.title ?? 'not named'}
                </span>
              ) : source ? (
                <span className='field-note block'>{source.title}</span>
              ) : null}
            </span>
            {onEdit ? <EditButton label={`Change ${EVENT_NAMES[event.kind].toLowerCase()} ${formatDate(event.date)}`} onClick={() => onEdit(event)} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

export function StoryText({ story, onEdit }: { story: Story; onEdit?: () => void }) {
  return (
    <article>
      <h4 className='font-heading text-[1.375rem] leading-tight italic'>{story.title}</h4>
      <div className='mt-2 grid gap-2.5 text-[0.9375rem] leading-relaxed'>
        {story.body.split(/\n{2,}/).map((text, n) => (
          <p key={n} className='whitespace-pre-line'>
            {text}
          </p>
        ))}
      </div>
      <p className='mt-2 flex justify-between gap-3 text-[0.8125rem] text-muted-foreground'>
        <span>{[story.teller && `Told by ${story.teller}`, formatDate(story.date)].filter(Boolean).join(', ')}</span>
        {onEdit ? <EditButton label={`Change the story ${story.title}`} onClick={onEdit} /> : null}
      </p>
    </article>
  );
}

export function PhotoFigure({ store, index, photo, me, onOpen, onEdit }: { store: Store; index: Index; photo: Photo; me?: string; onOpen: (id: string) => void; onEdit?: () => void }) {
  const [broken, setBroken] = useState(false);
  const marks = [...(index.marksIn.get(photo.id) ?? [])].sort((a, b) => a.x - b.x);
  const many = marks.length > 1;
  const missing = photo.file.startsWith('missing:') || broken;
  return (
    <figure data-photo={photo.id} tabIndex={-1} className='scroll-mt-3 outline-none'>
      {missing ? (
        <div className='grid place-items-center border border-dashed border-border px-4 py-10 text-center text-sm' style={{ aspectRatio: photo.width && photo.height ? `${photo.width}/${photo.height}` : '4/3', maxHeight: 220, width: '100%' }}>
          {photo.file.startsWith('missing:') ? 'This photo was named in a file, but the picture itself did not come along.' : 'This photo could not be loaded.'}
        </div>
      ) : (
        <div className='relative'>
          <img src={store.photoUrl(photo)} alt={photo.alt || photo.caption || 'A family photo'} width={photo.width} height={photo.height} loading='lazy' decoding='async' onError={() => setBroken(true)} className='block h-auto w-full border border-border bg-muted' />
          {many
            ? marks.map((mark, n) => (
                <span key={mark.id} aria-hidden='true' className={`absolute grid size-6 -translate-x-1/2 place-items-center border border-foreground text-xs font-semibold ${mark.personId === me ? 'bg-ochre' : 'bg-background'}`} style={{ left: `${mark.x * 100}%`, top: `${Math.min(92, mark.y * 100 + 13)}%` }}>
                  {n + 1}
                </span>
              ))
            : null}
        </div>
      )}
      <figcaption className='mt-2 text-[0.875rem] leading-snug'>
        <span className='flex items-baseline justify-between gap-3'>
          <span>{[photo.caption, formatDate(photo.date), index.places.get(photo.placeId)?.name].filter(Boolean).join('. ')}</span>
          {onEdit ? <EditButton label={`Change the photo ${photo.caption}`} onClick={onEdit} /> : null}
        </span>
        {many ? (
          <ol className='mt-1.5 flex flex-wrap gap-x-4 gap-y-1'>
            {marks.map((mark, n) => (
              <li key={mark.id}>
                {n + 1}{' '}
                {mark.personId ? (
                  <button type='button' className='link' onClick={() => onOpen(mark.personId)}>
                    {fullName(index.people.get(mark.personId))}
                  </button>
                ) : (
                  <span className='bg-[#f8e9c8] px-1'>Who is this?</span>
                )}
              </li>
            ))}
          </ol>
        ) : null}
      </figcaption>
    </figure>
  );
}
