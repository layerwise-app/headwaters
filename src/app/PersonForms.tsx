// Forms on a person's page: who they are, what happened, stories, and photos.

import { useState } from 'react';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { Textarea } from '~/components/ui/textarea';
import { config } from '~/config';
import { addOp, editOp, removeOp, removePersonOps } from '~/domain/changes';
import { formatDate } from '~/domain/dates';
import { firstName, fullName, storyPeople, type Index } from '~/domain/family';
import { isLiving } from '~/domain/privacy';
import { blank, type EventKind, type FamilyEvent, type Mark, type Op, type ParentKind, type ParentLink, type Person, type Photo, type Sex, type Story, type Union, type UnionKind } from '~/domain/types';
import { PARENT_KINDS } from './AddForm';
import { DateField, Field, PersonPicker, PlaceField, SaveNotes, SelectField, SourceField, TextField, dateError, placeOps, sourceOps, useSaver, type Saver } from './forms';
import { preparePhoto } from './photo';
import type { Store } from './store';

type Common = { store: Store; index: Index; onClose: () => void };

export const EVENT_NAMES: Record<EventKind, string> = {
  birth: 'Born',
  death: 'Died',
  residence: 'Lived',
  immigration: 'Arrived',
  occupation: 'Worked',
  military: 'Served',
  education: 'Studied',
  baptism: 'Baptized',
  burial: 'Buried',
  other: 'Something else'
};

function Buttons({ saver, onClose, label = 'Save', onRemove, removeLabel }: { saver: Saver; onClose: () => void; label?: string; onRemove?: () => void; removeLabel?: string }) {
  return (
    <div className='flex flex-wrap items-center gap-2'>
      <Button type='submit' disabled={saver.busy}>
        {saver.busy ? 'Saving…' : label}
      </Button>
      <Button type='button' variant='ghost' onClick={onClose}>
        Cancel
      </Button>
      {onRemove ? (
        <Button type='button' variant='destructive' className='ml-auto' onClick={onRemove} disabled={saver.busy}>
          {removeLabel ?? 'Remove'}
        </Button>
      ) : null}
    </div>
  );
}
function Form({ title, onSubmit, children }: { title: string; onSubmit: () => void; children: React.ReactNode }) {
  return (
    <form
      className='grid gap-4 border-t border-border bg-muted px-5 py-5'
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <h3 className='font-heading text-xl leading-tight'>{title}</h3>
      {children}
    </form>
  );
}

export function NamesForm({ store, index, onClose, person, onRemoved }: Common & { person: Person; onRemoved: () => void }) {
  const saver = useSaver(store);
  const [values, setValues] = useState(person);
  const [sure, setSure] = useState(false);
  const set = (key: keyof Person) => (value: string) => setValues((old) => ({ ...old, [key]: value }));
  const living = isLiving(index, person.id);
  const removal = removePersonOps(store.family, person.id);
  return (
    <Form
      title='Names and details'
      onSubmit={() => {
        const { id: _, ...rest } = values;
        const op = editOp('person', person, Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value])));
        void saver.submit(op ? [op] : [], `Changed the details of ${fullName(person)}`, onClose);
      }}
    >
      <div className='grid grid-cols-2 gap-3'>
        <TextField label='First names' value={values.given} onValue={set('given')} autoComplete='off' autoFocus />
        <TextField label='Surname' value={values.surname} onValue={set('surname')} autoComplete='off' />
        <TextField label='Surname at birth' value={values.birthSurname} onValue={set('birthSurname')} autoComplete='off' />
        <TextField label='Nickname' value={values.nickname} onValue={set('nickname')} autoComplete='off' />
      </div>
      <TextField label='Name as they wrote it' hint='In its own order and alphabet, such as “Varga József” or “Ружена Ковач”.' value={values.nativeName} onValue={set('nativeName')} autoComplete='off' />
      <SelectField<Sex>
        label='Sex'
        value={values.sex}
        onValue={(sex) => setValues((old) => ({ ...old, sex }))}
        options={[
          ['', 'Not recorded'],
          ['female', 'Female'],
          ['male', 'Male'],
          ['other', 'Another']
        ]}
      />
      <Field label='Note'>{(props) => <Textarea {...props} rows={3} value={values.note} onChange={(event) => set('note')(event.target.value)} />}</Field>
      {living && store.role === 'keeper' && store.mode !== 'sample' ? (
        <label className='flex items-start gap-3 text-sm'>
          <Checkbox className='mt-0.5' checked={values.shown} onCheckedChange={(shown) => setValues((old) => ({ ...old, shown: shown === true }))} />
          <span>
            Show {firstName(person)} on reader links
            <span className='field-note block'>Living people appear only as “Living” there. Turn this on after {firstName(person)} says yes.</span>
          </span>
        </label>
      ) : null}
      <SaveNotes saver={saver} family={store.family} />
      {sure ? (
        <div className='grid gap-2 border border-destructive bg-background p-3 text-sm'>
          <p>
            Remove {fullName(person)} from the river, with {removal.filter((op) => op.table === 'event').length} life events and {removal.filter((op) => op.table === 'parent' || op.table === 'union').length} family links? Stories and photos stay. You can undo this.
          </p>
          <div className='flex gap-2'>
            <Button type='button' size='sm' variant='destructive' onClick={() => void saver.submit(removal, `Removed ${fullName(person)}`, onRemoved)}>
              Remove
            </Button>
            <Button type='button' size='sm' variant='ghost' onClick={() => setSure(false)}>
              Keep
            </Button>
          </div>
        </div>
      ) : null}
      <Buttons saver={saver} onClose={onClose} onRemove={sure ? undefined : () => setSure(true)} removeLabel='Remove person' />
    </Form>
  );
}

export function EventForm({ store, index, onClose, person, event, kind = 'residence' }: Common & { person: Person; event?: FamilyEvent; kind?: EventKind }) {
  const saver = useSaver(store);
  const [type, setType] = useState<EventKind>(event?.kind ?? kind);
  const [date, setDate] = useState(event?.date ?? '');
  const [place, setPlace] = useState(index.places.get(event?.placeId ?? '')?.name ?? '');
  const [note, setNote] = useState(event?.note ?? '');
  const [source, setSource] = useState(index.sources.get(event?.sourceId ?? '')?.title ?? '');
  const second = !event && (type === 'birth' || type === 'death') && (index.eventsOf.get(person.id) ?? []).some((item) => item.kind === type);
  return (
    <Form
      title={event ? 'Change this event' : `Add to ${firstName(person)}'s life`}
      onSubmit={() => {
        if (dateError(date)) return saver.fail(dateError(date));
        if (!date.trim() && !place.trim() && !note.trim() && type !== 'death') return saver.fail('Write a date, a place, or a note.');
        const where = placeOps(store.family, place);
        const from = sourceOps(store.family, source);
        const values = { kind: type, date: formatDate(date), placeId: where.id, note: note.trim(), sourceId: from.id };
        const op = event ? editOp('event', event, values) : addOp('event', blank('event', { personId: person.id, ...values }));
        void saver.submit(op ? [...where.ops, ...from.ops, op] : [], `${event ? 'Changed' : 'Added'} “${EVENT_NAMES[type].toLowerCase()}” for ${fullName(person)}`, onClose);
      }}
    >
      <SelectField<EventKind> label='What happened' value={type} onValue={setType} options={Object.entries(EVENT_NAMES) as [EventKind, string][]} hint={second ? 'There is already 1 on record. Both will be shown, each with its source.' : undefined} />
      <DateField value={date} onValue={setDate} />
      <PlaceField family={store.family} value={place} onValue={setPlace} />
      <Field label='Note'>{(props) => <Textarea {...props} rows={2} value={note} onChange={(change) => setNote(change.target.value)} />}</Field>
      <SourceField family={store.family} value={source} onValue={setSource} />
      <SaveNotes saver={saver} family={store.family} />
      <Buttons saver={saver} onClose={onClose} onRemove={event ? () => void saver.submit([removeOp('event', event)], `Removed “${EVENT_NAMES[event.kind].toLowerCase()}” for ${fullName(person)}`, onClose) : undefined} />
    </Form>
  );
}

export function LinkForm({ store, index, onClose, link, union }: Common & { link?: ParentLink; union?: Union }) {
  const saver = useSaver(store);
  const [parentKind, setParentKind] = useState<ParentKind>(link?.kind ?? 'birth');
  const [kind, setKind] = useState<UnionKind>(union?.kind ?? 'married');
  const [start, setStart] = useState(union?.start ?? '');
  const [end, setEnd] = useState(union?.end ?? '');
  const [place, setPlace] = useState(index.places.get(union?.placeId ?? '')?.name ?? '');
  const name = (id: string) => fullName(index.people.get(id));
  const title = link ? `${name(link.parentId)} and ${name(link.childId)}` : `${name(union!.a)} and ${name(union!.b)}`;
  return (
    <Form
      title={title}
      onSubmit={() => {
        if (link) {
          const op = editOp('parent', link, { kind: parentKind });
          return void saver.submit(op ? [op] : [], `Changed how ${title} are related`, onClose);
        }
        if (dateError(start) || dateError(end)) return saver.fail(dateError(start) || dateError(end));
        const where = placeOps(store.family, place);
        const op = editOp('union', union!, { kind, start: formatDate(start), end: formatDate(end), placeId: where.id });
        void saver.submit(op ? [...where.ops, op] : [], `Changed the partnership of ${title}`, onClose);
      }}
    >
      {link ? (
        <SelectField label='Parent' value={parentKind} onValue={setParentKind} options={PARENT_KINDS} />
      ) : (
        <>
          <SelectField<UnionKind>
            label='Together as'
            value={kind}
            onValue={setKind}
            options={[
              ['married', 'Married'],
              ['partners', 'Partners'],
              ['unknown', 'Not sure']
            ]}
          />
          <DateField label='From' value={start} onValue={setStart} />
          <DateField label='Until, if they parted' value={end} onValue={setEnd} help={false} />
          <PlaceField family={store.family} value={place} onValue={setPlace} label='Where' />
        </>
      )}
      <SaveNotes saver={saver} family={store.family} />
      <Buttons
        saver={saver}
        onClose={onClose}
        removeLabel='Unlink'
        onRemove={() => void saver.submit([link ? removeOp('parent', link) : removeOp('union', union!)], `Unlinked ${title}`, onClose)}
      />
    </Form>
  );
}

function PeopleField({ index, value, onValue, label }: { index: Index; value: string[]; onValue: (ids: string[]) => void; label: string }) {
  const [adding, setAdding] = useState(false);
  return (
    <fieldset className='grid gap-2'>
      <legend className='mb-1.5 text-sm font-medium'>{label}</legend>
      <ul className='flex flex-wrap gap-2'>
        {value.map((id) => (
          <li key={id} className='flex items-center border border-border bg-background text-sm'>
            <span className='py-1 pl-2.5'>{fullName(index.people.get(id))}</span>
            <button type='button' className='px-2.5 py-1 hover:bg-accent' aria-label={`Take out ${fullName(index.people.get(id))}`} onClick={() => onValue(value.filter((other) => other !== id))}>
              ×
            </button>
          </li>
        ))}
        <li>
          <Button type='button' size='sm' variant='outline' onClick={() => setAdding(!adding)} aria-expanded={adding}>
            Add a person
          </Button>
        </li>
      </ul>
      {adding ? (
        <PersonPicker
          index={index}
          label='Who else?'
          exclude={new Set(value)}
          autoFocus
          onPick={(id) => {
            onValue([...value, id]);
            setAdding(false);
          }}
        />
      ) : null}
    </fieldset>
  );
}

export function StoryForm({ store, index, onClose, story, personId = '' }: Common & { story?: Story; personId?: string }) {
  const saver = useSaver(store);
  const [title, setTitle] = useState(story?.title ?? '');
  const [body, setBody] = useState(story?.body ?? '');
  const [teller, setTeller] = useState(story?.teller ?? '');
  const [date, setDate] = useState(story?.date ?? '');
  const [people, setPeople] = useState(story ? storyPeople(story) : personId ? [personId] : []);
  return (
    <Form
      title={story ? 'Change this story' : 'Tell a story'}
      onSubmit={() => {
        if (!body.trim()) return saver.fail('Write the story first. 1 sentence is enough.');
        if (dateError(date)) return saver.fail(dateError(date));
        const values = { title: title.trim() || body.trim().split(/\s+/).slice(0, 6).join(' '), body: body.trim(), teller: teller.trim(), date: formatDate(date), people: people.join(' ') };
        const op = story ? editOp('story', story, values) : addOp('story', blank('story', values));
        void saver.submit(op ? [op] : [], `${story ? 'Changed' : 'Added'} the story “${values.title}”`, onClose);
      }}
    >
      <Field label='The story' hint='Write it the way it was told. Small things matter most.'>
        {(props) => <Textarea {...props} autoFocus rows={7} value={body} onChange={(event) => setBody(event.target.value)} />}
      </Field>
      <TextField label='Title' value={title} onValue={setTitle} autoComplete='off' />
      <div className='grid grid-cols-2 gap-3'>
        <TextField label='Told by' value={teller} onValue={setTeller} autoComplete='off' />
        <DateField label='When it happened' value={date} onValue={setDate} help={false} />
      </div>
      <PeopleField index={index} label='People in it' value={people} onValue={setPeople} />
      <SaveNotes saver={saver} family={store.family} />
      <Buttons saver={saver} onClose={onClose} onRemove={story ? () => void saver.submit([removeOp('story', story)], `Removed the story “${story.title}”`, onClose) : undefined} />
    </Form>
  );
}

type Draft = Pick<Mark, 'id' | 'personId' | 'x' | 'y'>;

/** Click a face, then say who it is. Unknown faces become questions. */
export function PhotoForm({ store, index, onClose, photo, personId = '' }: Common & { photo?: Photo; personId?: string }) {
  const saver = useSaver(store);
  const [picture, setPicture] = useState<{ url: string; blob?: Blob; width: number; height: number } | null>(photo ? { url: store.photoUrl(photo), width: photo.width, height: photo.height } : null);
  const [marks, setMarks] = useState<Draft[]>(photo ? (index.marksIn.get(photo.id) ?? []).map(({ id, personId: who, x, y }) => ({ id, personId: who, x, y })) : []);
  const [active, setActive] = useState('');
  const [caption, setCaption] = useState(photo?.caption ?? '');
  const [alt, setAlt] = useState(photo?.alt ?? '');
  const [date, setDate] = useState(photo?.date ?? '');
  const [place, setPlace] = useState(index.places.get(photo?.placeId ?? '')?.name ?? '');
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    saver.clear();
    setReading(true);
    try {
      const ready = await preparePhoto(file, store.mode === 'server' ? config.limits.photoSide : 1400);
      if (picture?.blob) URL.revokeObjectURL(picture.url);
      setPicture({ url: URL.createObjectURL(ready.blob), blob: ready.blob, width: ready.width, height: ready.height });
      setMarks(personId ? [{ id: 'new-0', personId, x: 0.5, y: 0.4 }] : []);
    } catch (error) {
      saver.fail((error as Error).message);
    } finally {
      setReading(false);
    }
  };
  const save = async () => {
    if (!picture) return saver.fail('Choose a photo first.');
    if (dateError(date)) return saver.fail(dateError(date));
    let file = photo?.file ?? '';
    if (picture.blob) {
      setSending(true);
      try {
        file = await store.keepPhoto(picture.blob);
      } catch (error) {
        setSending(false);
        return saver.fail((error as Error).message || 'The photo could not be sent. Try again.');
      }
      setSending(false);
    }
    const where = placeOps(store.family, place);
    const values = { file, width: picture.width, height: picture.height, date: formatDate(date), placeId: where.id, caption: caption.trim(), alt: alt.trim() };
    const row = photo ?? blank('photo', values);
    const ops: Op[] = [...where.ops];
    if (photo) {
      const op = editOp('photo', photo, values);
      if (op) ops.push(op);
    } else ops.push(addOp('photo', row));
    const before = photo ? (index.marksIn.get(photo.id) ?? []) : [];
    for (const mark of before) {
      const now = marks.find((item) => item.id === mark.id);
      const op = now ? editOp('mark', mark, { personId: now.personId, x: now.x, y: now.y }) : removeOp('mark', mark);
      if (op) ops.push(op);
    }
    for (const mark of marks) if (!before.some((item) => item.id === mark.id)) ops.push(addOp('mark', blank('mark', { photoId: row.id, personId: mark.personId, x: mark.x, y: mark.y })));
    await saver.submit(ops, `${photo ? 'Changed' : 'Added'} a photo${values.caption ? `: ${values.caption}` : ''}`, onClose);
  };
  const current = marks.find((mark) => mark.id === active);
  return (
    <Form title={photo ? 'Change this photo' : 'Add a photo'} onSubmit={() => void save()}>
      {picture ? (
        <div className='grid gap-2'>
          <div className='relative'>
            <img src={picture.url} alt={alt || 'The photo you chose'} width={picture.width} height={picture.height} className='block h-auto w-full border border-border' />
            <button
              type='button'
              className='absolute inset-0 cursor-crosshair'
              aria-label='Mark a person in the photo'
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                const keyboard = event.detail === 0;
                const id = `new-${Date.now()}`;
                setMarks((old) => [...old, { id, personId: '', x: keyboard ? 0.5 : Math.round(((event.clientX - rect.left) / rect.width) * 1000) / 1000, y: keyboard ? 0.4 : Math.round(((event.clientY - rect.top) / rect.height) * 1000) / 1000 }]);
                setActive(id);
              }}
            />
            {marks.map((mark, n) => (
              <button
                key={mark.id}
                type='button'
                aria-pressed={mark.id === active}
                aria-label={`Mark ${n + 1}: ${mark.personId ? fullName(index.people.get(mark.personId)) : 'not known'}. Arrow keys move it.`}
                className='absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center border-2 border-foreground bg-background text-[0.8125rem] font-semibold aria-pressed:bg-ochre'
                style={{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%` }}
                onClick={() => setActive(mark.id)}
                onKeyDown={(event) => {
                  const by = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[event.key];
                  if (!by) return;
                  event.preventDefault();
                  setMarks((old) => old.map((item) => (item.id === mark.id ? { ...item, x: Math.min(1, Math.max(0, item.x + by[0]!)), y: Math.min(1, Math.max(0, item.y + by[1]!)) } : item)));
                }}
              >
                {n + 1}
              </button>
            ))}
          </div>
          <p className='field-note'>Click a face to mark it, then say who it is. Leave it open if nobody knows.</p>
          {marks.length ? (
            <ol className='grid gap-1 text-sm'>
              {marks.map((mark, n) => (
                <li key={mark.id} className='flex items-center gap-2'>
                  <span className='grid size-6 shrink-0 place-items-center border border-border bg-background text-xs font-semibold'>{n + 1}</span>
                  <button type='button' className='link mr-auto text-left' onClick={() => setActive(mark.id === active ? '' : mark.id)}>
                    {mark.personId ? fullName(index.people.get(mark.personId)) : 'Not known. Who is this?'}
                  </button>
                  <button type='button' className='px-2 py-1 hover:bg-accent' aria-label={`Take mark ${n + 1} away`} onClick={() => setMarks((old) => old.filter((item) => item.id !== mark.id))}>
                    ×
                  </button>
                </li>
              ))}
            </ol>
          ) : null}
          {current ? (
            <PersonPicker
              key={current.id}
              index={index}
              label={`Who is number ${marks.indexOf(current) + 1}?`}
              onPick={(id) => {
                setMarks((old) => old.map((mark) => (mark.id === current.id ? { ...mark, personId: id } : mark)));
                setActive('');
              }}
            />
          ) : null}
        </div>
      ) : null}
      {photo ? null : (
        <Field label={picture ? 'Choose another photo' : 'Photo'} hint='JPEG, PNG, or WebP up to 10 MB. It is made smaller here first, and its location data is taken out.'>
          {(props) => <input {...props} type='file' accept='image/jpeg,image/png,image/webp' className='w-full border border-border bg-background p-2 text-sm file:mr-3 file:border-0 file:bg-accent file:px-3 file:py-1.5 file:text-sm file:font-medium' onChange={(event) => void choose(event.target.files?.[0])} />}
        </Field>
      )}
      {reading ? <p className='field-note' role='status'>Making the photo smaller…</p> : null}
      <TextField label='Caption' value={caption} onValue={setCaption} autoComplete='off' />
      <TextField label='What it shows' hint='Read aloud to people who can’t see the photo.' value={alt} onValue={setAlt} autoComplete='off' />
      <DateField label='Taken' value={date} onValue={setDate} help={false} placeholder='summer 1938' />
      <PlaceField family={store.family} value={place} onValue={setPlace} />
      <SaveNotes saver={saver} family={store.family} />
      <Buttons
        saver={sending ? { ...saver, busy: true } : saver}
        onClose={onClose}
        onRemove={photo ? () => void saver.submit([...(index.marksIn.get(photo.id) ?? []).map((mark) => removeOp('mark', mark)), removeOp('photo', photo)], `Removed a photo${photo.caption ? `: ${photo.caption}` : ''}`, onClose) : undefined}
      />
    </Form>
  );
}
