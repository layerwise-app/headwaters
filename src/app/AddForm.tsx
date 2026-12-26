import { useState } from 'react';
import { Button } from '~/components/ui/button';
import { addRelativeOps, partnersOf, type AddKind } from '~/domain/add';
import { firstName, fullName, type Index } from '~/domain/family';
import type { ParentKind } from '~/domain/types';
import { DateField, PersonPicker, SaveNotes, SelectField, TextField, dateError, useSaver } from './forms';
import type { Store } from './store';

const TITLES: Record<AddKind, (name: string) => string> = {
  parent: (name) => `Add a parent of ${name}`,
  partner: (name) => `Add a partner of ${name}`,
  child: (name) => `Add a child of ${name}`,
  sibling: (name) => `Add a sibling of ${name}`,
  alone: () => 'Add someone'
};
export const PARENT_KINDS: [ParentKind, string][] = [
  ['birth', 'By birth'],
  ['adoptive', 'By adoption'],
  ['step', 'Step'],
  ['foster', 'Foster'],
  ['unknown', 'Not sure']
];

/** 2 fields. Everything else can wait. */
export function AddForm({ store, index, kind, anchorId, onDone, onCancel, title }: { store: Store; index: Index; kind: AddKind; anchorId: string; title?: string; onDone: (personId: string) => void; onCancel?: () => void }) {
  const saver = useSaver(store);
  const anchor = index.people.get(anchorId);
  const partners = partnersOf(store.family, anchorId);
  const [name, setName] = useState('');
  const [born, setBorn] = useState('');
  const [other, setOther] = useState(partners[0] ?? '');
  const [parentKind, setParentKind] = useState<ParentKind>('birth');
  const [existing, setExisting] = useState(false);
  const lends = (kind === 'child' || kind === 'sibling') && anchor?.surname;
  const single = name.trim() && !/\s/.test(name.trim());

  const save = (existingId?: string) => {
    if (!existingId && !name.trim()) return saver.fail('Write a name. A first name is enough.');
    if (!existingId && dateError(born)) return saver.fail(dateError(born));
    const { ops, personId } = addRelativeOps(store.family, { kind, anchorId, name, born, existingId, otherParentId: kind === 'child' ? other : '', parentKind });
    const who = existingId ? fullName(index.people.get(existingId)) : name.trim();
    if (!ops.length) return saver.fail(`${who} is already there.`);
    void saver.submit(ops, anchor ? `Added ${who} as a ${kind} of ${firstName(anchor)}` : `Added ${who}`, () => onDone(personId));
  };

  return (
    // Escape puts the form away from any field in it.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form
      className='grid gap-4'
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && onCancel) {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <h2 className='font-heading text-xl leading-tight'>{title ?? TITLES[kind](firstName(anchor))}</h2>
      {existing ? (
        <PersonPicker index={index} label='Already on the river' exclude={new Set([anchorId])} autoFocus onPick={(id) => save(id)} />
      ) : (
        <>
          <TextField label='Name' value={name} onValue={setName} autoFocus autoComplete='off' hint={lends && single ? `Becomes ${name.trim()} ${anchor!.surname}. Add another surname if it's different.` : undefined} />
          <DateField label='Born' value={born} onValue={setBorn} help={false} placeholder='about 1890' />
        </>
      )}
      {kind === 'child' && partners.length > 1 ? (
        <SelectField label='Other parent' value={other} onValue={setOther} options={[...partners.map((id) => [id, fullName(index.people.get(id))] as const), ['', 'Someone else, or not known']]} />
      ) : null}
      {kind === 'parent' || (kind === 'child' && existing) ? <SelectField label='Parent' value={parentKind} onValue={setParentKind} options={PARENT_KINDS} /> : null}
      <SaveNotes saver={saver} family={store.family} />
      <div className='flex flex-wrap items-center gap-3'>
        {existing ? null : (
          <Button type='submit' disabled={saver.busy}>
            {saver.busy ? 'Adding…' : 'Add to the river'}
          </Button>
        )}
        {onCancel ? (
          <Button type='button' variant='ghost' onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
      {anchor && index.people.size > 1 ? (
        <button type='button' className='link justify-self-start text-[0.8125rem]' onClick={() => setExisting(!existing)}>
          {existing ? 'Add someone new instead' : 'Choose someone already on the river'}
        </button>
      ) : null}
    </form>
  );
}
