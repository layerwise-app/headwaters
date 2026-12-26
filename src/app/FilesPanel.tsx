import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { config } from '~/config';
import { addOp } from '~/domain/changes';
import { cleanOps } from '~/domain/clean';
import { exportGedcom, importGedcom, type GedcomImport, type GedcomVersion } from '~/domain/gedcom';
import { redactLiving } from '~/domain/privacy';
import { newId, TABLES, type Family, type Op } from '~/domain/types';
import { Field, SaveNotes, SelectField, useSaver } from './forms';
import { PanelTitle, Waiting } from './panels';
import { Section } from './PersonPanel';
import type { Store } from './store';

export function saveFile(name: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const fileName = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'family';

/** New IDs, so a second import never lands on top of the first. */
export function importOps(family: Family): Op[] {
  const ids = new Map<string, string>();
  for (const table of TABLES) for (const row of family[table]) ids.set(row.id, newId());
  const swap = (value: unknown) => (typeof value === 'string' && ids.has(value) ? ids.get(value)! : value);
  const ops: Op[] = [];
  for (const table of TABLES) {
    for (const row of family[table]) {
      const fresh = { ...row, id: ids.get(row.id)! } as Record<string, unknown> & { id: string };
      for (const key of ['a', 'b', 'childId', 'parentId', 'personId', 'photoId', 'placeId', 'sourceId']) if (key in fresh) fresh[key] = swap(fresh[key]);
      if (table === 'story') fresh.people = String(fresh.people).split(/\s+/).map(swap).join(' ');
      ops.push(addOp(table, fresh as never));
    }
  }
  return cleanOps(ops, 60_000);
}

/** A big import goes to the server in several changes that each fit. */
export function splitOps(ops: Op[], most = 3500, size = 900_000): Op[][] {
  const parts: Op[][] = [];
  let part: Op[] = [];
  let used = 0;
  for (const op of ops) {
    const length = JSON.stringify(op).length;
    if (part.length >= most || (part.length && used + length > size)) {
      parts.push(part);
      part = [];
      used = 0;
    }
    part.push(op);
    used += length;
  }
  if (part.length) parts.push(part);
  return parts;
}

export function FilesPanel({ store }: { store: Store }) {
  const saver = useSaver(store);
  const [version, setVersion] = useState<GedcomVersion>('7.0');
  const [hide, setHide] = useState(true);
  const [reading, setReading] = useState(false);
  const [found, setFound] = useState<GedcomImport | null>(null);
  const [error, setError] = useState('');
  const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
  const read = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    setFound(null);
    saver.clear();
    if (file.size > config.limits.gedcomBytes) return setError('GEDCOM files can be up to 12 MB.');
    setReading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const wide = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
      const text = new TextDecoder(wide ? (bytes[0] === 0xff ? 'utf-16le' : 'utf-16be') : 'utf-8').decode(bytes);
      if (!/^\uFEFF?\s*0 +HEAD/.test(text)) throw new Error('This does not look like a GEDCOM file. The first line should be “0 HEAD”.');
      const result = importGedcom(text);
      if (!result.counts.people) throw new Error('No people were found in this file.');
      setFound(result);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setReading(false);
    }
  };
  return (
    <>
      <PanelTitle note='GEDCOM is the file other family tree programs read and write.'>Import and export</PanelTitle>
      <Section title='Export'>
        <div className='grid gap-4'>
          <SelectField
            label='Version'
            value={version}
            onValue={setVersion}
            options={[
              ['7.0', 'GEDCOM 7'],
              ['5.5.1', 'GEDCOM 5.5.1, for older programs']
            ]}
          />
          {store.canEdit ? (
            <label className='flex items-start gap-3 text-sm'>
              <Checkbox className='mt-0.5' checked={hide} onCheckedChange={(value) => setHide(value === true)} />
              <span>
                Show living people only as “Living”
                <span className='field-note block'>Leave this on when the file goes to someone outside the family.</span>
              </span>
            </label>
          ) : null}
          <Button
            className='justify-self-start'
            variant='secondary'
            disabled={!store.family.person.length}
            onClick={() => {
              const family = hide || !store.canEdit ? redactLiving(store.family) : store.family;
              saveFile(`${fileName(store.family.name)}.ged`, 'text/vnd.familysearch.gedcom', exportGedcom(family, version));
              toast(`Exported ${count(family.person.length, 'person', 'people')}`);
            }}
          >
            Download the file
          </Button>
        </div>
      </Section>
      {store.canEdit ? (
        <Section title='Import'>
          <div className='grid gap-4'>
            <Field label='GEDCOM file' hint='You see what is in it before anything is added.' error={error}>
              {(props) => <input {...props} type='file' accept='.ged,.gedcom,text/plain' className='w-full border border-border bg-background p-2 text-sm file:mr-3 file:border-0 file:bg-accent file:px-3 file:py-1.5 file:text-sm file:font-medium' onChange={(event) => void read(event.target.files?.[0])} />}
            </Field>
            {reading ? <Waiting>Reading the file…</Waiting> : null}
            {found ? (
              <div className='grid gap-4 text-[0.9375rem]'>
                <p>
                  GEDCOM {found.version || 'of an unknown version'} with {count(found.counts.people, 'person', 'people')}, {count(found.counts.unions, 'partnership', 'partnerships')}, {count(found.counts.stories, 'story', 'stories')}, {count(found.counts.photos, 'photo', 'photos')}, and {count(found.counts.sources, 'source', 'sources')}.
                </p>
                {found.warnings.length ? (
                  <ul className='grid gap-2 border border-border bg-[#f8e9c8] p-3 text-sm'>
                    {found.warnings.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                ) : null}
                {found.unread.length ? (
                  <details className='border border-border p-3 text-sm'>
                    <summary className='cursor-pointer font-medium'>{count(found.unread.length, 'line', 'lines')} without a field here</summary>
                    <p className='field-note mt-2'>These words are kept in the note of the person they belong to.</p>
                    <ul className='mt-2 grid max-h-56 gap-1.5 overflow-auto font-mono text-xs'>
                      {found.unread.slice(0, 400).map((item) => (
                        <li key={item.line} className='break-words'>
                          Line {item.line}: {item.text}
                          {item.about ? ` (${item.about})` : ''}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <p>Every line was understood.</p>
                )}
                {store.family.person.length ? <p className='field-note'>These people are added next to the {count(store.family.person.length, 'person', 'people')} already here. Use “Same person twice?” afterward to join them.</p> : null}
                <SaveNotes saver={saver} family={store.family} />
                <Button
                  className='justify-self-start'
                  disabled={saver.busy}
                  onClick={() => {
                    let ops: Op[];
                    try {
                      ops = importOps(found.family);
                    } catch (problem) {
                      return saver.fail((problem as Error).message);
                    }
                    const summary = `Imported ${count(found.counts.people, 'person', 'people')} from a GEDCOM file`;
                    const parts = store.mode === 'server' ? splitOps(ops) : [ops];
                    const next = (n: number): void => {
                      if (n === parts.length) return setFound(null);
                      void saver.submit(parts[n]!, parts.length > 1 ? `${summary}, part ${n + 1} of ${parts.length}` : summary, () => next(n + 1));
                    };
                    next(0);
                  }}
                >
                  {saver.busy ? 'Adding…' : `Add ${count(found.counts.people, 'person', 'people')}`}
                </Button>
              </div>
            ) : null}
          </div>
        </Section>
      ) : null}
    </>
  );
}
