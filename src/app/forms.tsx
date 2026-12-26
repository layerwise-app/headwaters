// Shared pieces for every form: fields, dates that explain themselves, places
// and sources that are created by typing them, and what happens on saving.

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { Input } from '~/components/ui/input';
import { NativeSelect } from '~/components/ui/native-select';
import { addOp, settleOps, type Clash } from '~/domain/changes';
import { formatDate, parseDate } from '~/domain/dates';
import { fullName, lifespan, type Index } from '~/domain/family';
import { newProblems } from '~/domain/rules';
import { blank, type Family, type Op } from '~/domain/types';
import type { SaveReply, Store } from './store';

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode }) {
  const id = useId();
  const note = error || hint;
  return (
    <div className='grid gap-1.5'>
      <label htmlFor={id} className='text-sm font-medium'>
        {label}
      </label>
      {children({ id, ...(note ? { 'aria-describedby': `${id}-note` } : {}), ...(error ? { 'aria-invalid': true } : {}) })}
      {note ? (
        <p id={`${id}-note`} className={error ? 'text-[0.8125rem] leading-snug text-destructive' : 'field-note'}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

/** Keeps what someone typed before the page was ready. */
export function useEarlyText<T extends HTMLInputElement | HTMLTextAreaElement>(value: string, onValue: (value: string) => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const early = ref.current?.value ?? '';
    if (early && early !== value) onValue(early);
    // Only once, for text from before this ran.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}

export function TextField({ label, hint, error, value, onValue, ...rest }: { label: string; hint?: ReactNode; error?: string; value: string; onValue: (value: string) => void } & Omit<React.ComponentProps<'input'>, 'value' | 'onChange'>) {
  const ref = useEarlyText<HTMLInputElement>(value, onValue);
  return (
    <Field label={label} hint={hint} error={error}>
      {(props) => <Input ref={ref} {...props} {...rest} value={value} onChange={(event) => onValue(event.target.value)} />}
    </Field>
  );
}

export function SelectField<T extends string>({ label, hint, value, onValue, options }: { label: string; hint?: ReactNode; value: T; onValue: (value: T) => void; options: readonly (readonly [T, string])[] }) {
  return (
    <Field label={label} hint={hint}>
      {(props) => (
        <NativeSelect {...props} className='w-full' value={value} onChange={(event) => onValue(event.target.value as T)}>
          {options.map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </NativeSelect>
      )}
    </Field>
  );
}

export const DATE_HELP = 'Write what you know: “1890”, “about 1890”, “before 1912”, “between 1901 and 1904”, “spring 1945”, or “May 14, 1926”.';
export function dateError(value: string): string {
  return value.trim() && !parseDate(value) ? `“${value.trim()}” doesn't read as a date. Try “about 1890” or “spring 1945”.` : '';
}
export function DateField({ label = 'Date', value, onValue, help = true, ...rest }: { label?: string; value: string; onValue: (value: string) => void; help?: boolean } & Omit<React.ComponentProps<'input'>, 'value' | 'onChange'>) {
  const [left, setLeft] = useState(false);
  const read = value.trim() && parseDate(value) ? formatDate(value) : '';
  return (
    <TextField
      label={label}
      value={value}
      onValue={onValue}
      onBlur={() => setLeft(true)}
      error={left ? dateError(value) : ''}
      hint={read && read !== value.trim() ? `Reads as: ${read}` : help ? DATE_HELP : undefined}
      autoComplete='off'
      {...rest}
    />
  );
}

/** Free text that matches a known place, or becomes a new one when saved. */
export function PlaceField({ family, value, onValue, label = 'Place' }: { family: Family; value: string; onValue: (value: string) => void; label?: string }) {
  const list = useId();
  return (
    <>
      <TextField label={label} value={value} onValue={onValue} list={list} placeholder='Halifax, Nova Scotia' autoComplete='off' />
      <datalist id={list}>
        {family.place.map((place) => (
          <option key={place.id} value={place.name}>
            {place.region}
          </option>
        ))}
      </datalist>
    </>
  );
}
export function placeOps(family: Family, name: string): { id: string; ops: Op[] } {
  const clean = name.trim();
  if (!clean) return { id: '', ops: [] };
  const known = family.place.find((place) => place.name.toLowerCase() === clean.toLowerCase());
  if (known) return { id: known.id, ops: [] };
  const place = blank('place', { name: clean, region: clean.split(',')[0]!.trim() });
  return { id: place.id, ops: [addOp('place', place)] };
}
export function SourceField({ family, value, onValue }: { family: Family; value: string; onValue: (value: string) => void }) {
  const list = useId();
  return (
    <>
      <TextField label='Where does this come from?' hint='A record, a letter, or the person who told you.' value={value} onValue={onValue} list={list} autoComplete='off' />
      <datalist id={list}>
        {family.source.map((source) => (
          <option key={source.id} value={source.title}>
            {source.kind}
          </option>
        ))}
      </datalist>
    </>
  );
}
export function sourceOps(family: Family, title: string): { id: string; ops: Op[] } {
  const clean = title.trim();
  if (!clean) return { id: '', ops: [] };
  const known = family.source.find((source) => source.title.toLowerCase() === clean.toLowerCase());
  if (known) return { id: known.id, ops: [] };
  const source = blank('source', { title: clean });
  return { id: source.id, ops: [addOp('source', source)] };
}

export function PersonPicker({ index, label, exclude, onPick, autoFocus }: { index: Index; label: string; exclude?: Set<string>; onPick: (id: string) => void; autoFocus?: boolean }) {
  const [text, setText] = useState('');
  const found = useMemo(() => searchPeople(index, text).filter((id) => !exclude?.has(id)), [index, text, exclude]);
  const show = found.slice(0, text.trim() ? 30 : 8);
  return (
    <div className='grid gap-2'>
      <TextField label={label} value={text} onValue={setText} autoComplete='off' autoFocus={autoFocus} type='search' placeholder='Name, nickname, or year' />
      <p className='sr-only' role='status'>
        {found.length} {found.length === 1 ? 'person' : 'people'} found
      </p>
      {show.length ? (
        <ul className='max-h-72 overflow-auto border border-border'>
          {show.map((id) => (
            <li key={id} className='border-b border-rule last:border-0'>
              <button type='button' className='flex w-full items-baseline justify-between gap-3 px-3 py-2.5 text-left hover:bg-accent focus-visible:outline-offset-[-3px]' onClick={() => onPick(id)}>
                <span className='font-heading text-[1.0625rem] leading-tight'>{fullName(index.people.get(id))}</span>
                <span className='shrink-0 text-[0.8125rem] text-muted-foreground tabular-nums'>{lifespan(index, id)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className='field-note'>Nobody on this river matches “{text.trim()}”.</p>
      )}
    </div>
  );
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export function searchPeople(index: Index, text: string): string[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  const people = [...index.people.values()];
  if (!words.length) return people.map((person) => person.id);
  return people
    .map((person) => {
      const where = (index.eventsOf.get(person.id) ?? []).map((event) => index.places.get(event.placeId)?.name ?? '').join(' ');
      const name = plain(`${person.given} ${person.surname} ${person.birthSurname} ${person.nickname} ${person.nativeName}`);
      const rest = plain(`${lifespan(index, person.id)} ${where}`);
      const score = words.reduce((sum, word) => sum + (name.startsWith(word) ? 4 : new RegExp(`(^|\\s)${word.replace(/[^\p{L}\p{N}]/gu, '')}`, 'u').test(name) ? 3 : name.includes(word) ? 2 : rest.includes(word) ? 1 : -99), 0);
      return { id: person.id, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.id);
}

export type Saver = {
  busy: boolean;
  error: string;
  unlikely: string[];
  clashes: Clash[];
  submit: (ops: Op[], summary: string, after?: () => void) => Promise<void>;
  confirm: () => void;
  settle: (useMine: boolean) => void;
  fail: (message: string) => void;
  clear: () => void;
};

/** Saves a change, warns about what's unlikely, and settles clashes in words. */
export function useSaver(store: Store): Saver {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [unlikely, setUnlikely] = useState<string[]>([]);
  const [clashes, setClashes] = useState<Clash[]>([]);
  const [held, setHeld] = useState<{ ops: Op[]; summary: string; after?: () => void } | null>(null);
  const clear = () => {
    setError('');
    setUnlikely([]);
    setClashes([]);
    setHeld(null);
  };
  const send = async (ops: Op[], summary: string, after?: () => void) => {
    setBusy(true);
    const reply = await store.save(ops, summary);
    setBusy(false);
    if (reply.ok) {
      clear();
      after?.();
      savedToast(store, summary, reply.changeId);
      return;
    }
    if (reply.clashes?.length) {
      setClashes(reply.clashes);
      setHeld({ ops, summary, after });
    } else setError(reply.message);
  };
  return {
    busy,
    error,
    unlikely,
    clashes,
    clear,
    fail: setError,
    submit: async (ops, summary, after) => {
      clear();
      if (!ops.length) return after?.();
      const found = newProblems(store.family, ops);
      const impossible = found.find((problem) => problem.level === 'impossible');
      if (impossible) return setError(impossible.text);
      if (found.length) {
        setUnlikely(found.map((problem) => problem.text));
        setHeld({ ops, summary, after });
        return;
      }
      await send(ops, summary, after);
    },
    confirm: () => {
      if (!held) return;
      setUnlikely([]);
      void send(held.ops, held.summary, held.after);
    },
    settle: (useMine) => {
      if (!held) return;
      const ops = settleOps(store.family, held.ops, useMine);
      setClashes([]);
      if (ops.length) void send(ops, held.summary, held.after);
      else {
        const { after } = held;
        clear();
        after?.();
      }
    }
  };
}

export function savedToast(store: Store, summary: string, changeId: string) {
  toast(summary, {
    description: store.mode === 'sample' ? 'This is the sample, so changes last until you leave the page.' : undefined,
    action: changeId
      ? {
          label: 'Undo',
          onClick: () => {
            void store.undo(changeId).then((reply) => toast(reply.ok ? 'Undone' : undoMessage(reply)));
          }
        }
      : undefined
  });
}
export function undoMessage(reply: Exclude<SaveReply, { ok: true }>): string {
  if (!reply.clashes?.length) return reply.message;
  return reply.clashes.some((clash) => clash.reason === 'in-use')
    ? 'Others have added to this since, so it stays. Open History to undo the rest.'
    : 'Someone changed this again since. Open History to see how to undo the rest.';
}

const FIELD_WORDS: Record<string, string> = { given: 'First names', surname: 'Surname', birthSurname: 'Surname at birth', nickname: 'Nickname', nativeName: 'Name in its own order', sex: 'Sex', note: 'Note', shown: 'Shown on shared links', date: 'Date', placeId: 'Place', sourceId: 'Source', kind: 'Kind', start: 'Start', end: 'End', title: 'Title', body: 'Story', teller: 'Told by', people: 'People', caption: 'Caption', alt: 'Description', name: 'Name', region: 'Group on the map', personId: 'Person' };
function valueWords(family: Family, field: string, value: string): string {
  if (!value) return 'Empty';
  if (field === 'placeId') return family.place.find((row) => row.id === value)?.name ?? 'Another place';
  if (field === 'sourceId') return family.source.find((row) => row.id === value)?.title ?? 'Another source';
  if (field === 'personId') return fullName(family.person.find((row) => row.id === value));
  return value.length > 160 ? `${value.slice(0, 160)}…` : value;
}

/** What stands between a form and saving: errors, doubts, and clashes. */
const intoView = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'nearest' });
export function SaveNotes({ saver, family }: { saver: Saver; family: Family }) {
  if (saver.clashes.length) {
    return (
      <div ref={intoView} role='alert' className='grid gap-3 border border-border bg-[#f8e9c8] p-3 text-sm'>
        <p className='font-medium'>Someone changed this while you were writing.</p>
        {saver.clashes.map((clash, n) =>
          clash.field ? (
            <dl key={n} className='grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-1'>
              <dt className='col-span-2 font-medium'>{FIELD_WORDS[clash.field] ?? clash.field}</dt>
              <dt>Theirs</dt>
              <dd className='break-words'>{valueWords(family, clash.field, clash.current)}</dd>
              <dt>Yours</dt>
              <dd className='break-words'>{clash.op.set ? valueWords(family, clash.field, String(clash.op.set[clash.field] ?? '')) : 'Remove it'}</dd>
            </dl>
          ) : (
            <p key={n}>{clash.reason === 'gone' ? 'It was removed from the river.' : 'It was already added.'}</p>
          )
        )}
        <div className='flex flex-wrap gap-2'>
          <Button type='button' size='sm' variant='outline' onClick={() => saver.settle(false)}>
            Keep theirs
          </Button>
          <Button type='button' size='sm' onClick={() => saver.settle(true)}>
            Use mine
          </Button>
        </div>
      </div>
    );
  }
  if (saver.unlikely.length) {
    return (
      <div ref={intoView} role='alert' className='grid gap-2 border border-border bg-[#f8e9c8] p-3 text-sm'>
        {saver.unlikely.map((text) => (
          <p key={text}>{text}</p>
        ))}
        <p>Is that right? It can be saved as it is.</p>
        <Button type='button' size='sm' variant='outline' className='justify-self-start' onClick={saver.confirm}>
          Save it anyway
        </Button>
      </div>
    );
  }
  if (saver.error) {
    return (
      <p ref={intoView} role='alert' className='border-l-4 border-line pl-3 text-sm'>
        {saver.error}
      </p>
    );
  }
  return null;
}
