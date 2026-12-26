// Take it to the reunion: 1 large poster, or ordinary sheets taped together.

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import serif from '@fontsource/old-standard-tt/files/old-standard-tt-latin-400-normal.woff2?url';
import serifExt from '@fontsource/old-standard-tt/files/old-standard-tt-latin-ext-400-normal.woff2?url';
import italic from '@fontsource/old-standard-tt/files/old-standard-tt-latin-400-italic.woff2?url';
import italicExt from '@fontsource/old-standard-tt/files/old-standard-tt-latin-ext-400-italic.woff2?url';
import sans from '@fontsource-variable/libre-franklin/files/libre-franklin-latin-wght-normal.woff2?url';
import sansExt from '@fontsource-variable/libre-franklin/files/libre-franklin-latin-ext-wght-normal.woff2?url';
import { toast } from 'sonner';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { config } from '~/config';
import { ancestorsOf, descendantsOf, fullName, indexFamily, lifespan, type Index } from '~/domain/family';
import { layoutRiver } from '~/domain/layout';
import { posterSvg } from '~/domain/poster';
import { redactLiving } from '~/domain/privacy';
import { cutSheets, subsetFamily, withPartners } from '~/domain/subset';
import { SelectField, TextField, searchPeople } from './forms';
import { fileName, saveFile } from './FilesPanel';
import { toDataUrl, type Store } from './store';

const PAPERS = {
  '24x36': { name: 'Poster, 24 × 36 in', width: 24, height: 36, sheet: false },
  '18x24': { name: 'Poster, 18 × 24 in', width: 18, height: 24, sheet: false },
  a1: { name: 'Poster, A1', width: 23.39, height: 33.11, sheet: false },
  letter: { name: 'Letter sheets, taped together', width: 8.5, height: 11, sheet: true },
  a4: { name: 'A4 sheets, taped together', width: 8.27, height: 11.69, sheet: true }
} as const;
type Paper = keyof typeof PAPERS;
type Who = 'all' | 'below' | 'above' | 'choose';

async function fontCss(): Promise<string> {
  const latinExt = 'U+0100-02BA,U+1E00-1E9F,U+20A0-20C0';
  const rules: [string, string, string, string, string][] = [
    ['Old Standard TT', 'normal', '400', serifExt, latinExt],
    ['Old Standard TT', 'normal', '400', serif, 'U+0000-00FF,U+2000-206F'],
    ['Old Standard TT', 'italic', '400', italicExt, latinExt],
    ['Old Standard TT', 'italic', '400', italic, 'U+0000-00FF,U+2000-206F'],
    ['Libre Franklin Variable', 'normal', '100 900', sansExt, latinExt],
    ['Libre Franklin Variable', 'normal', '100 900', sans, 'U+0000-00FF,U+2000-206F']
  ];
  const files = await Promise.all(rules.map(async ([, , , url]) => toDataUrl(new Blob([await (await fetch(url)).arrayBuffer()], { type: 'font/woff2' }))));
  return rules.map(([family, style, weight, , range], n) => `@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};src:url(${files[n]}) format('woff2');unicode-range:${range}}`).join('');
}

/** The map, the preview, and the paper copy are on 1 page, so each needs its own IDs. */
const withIds = (body: string, prefix: string) => body.replaceAll(' id="', ` id="${prefix}`).replaceAll('href="#', `href="#${prefix}`).replaceAll('url(#', `url(#${prefix}`);

export function PrintView({ store, index, chosen, onClose }: { store: Store; index: Index; chosen: string; onClose: () => void }) {
  const [title, setTitle] = useState(store.family.name);
  const [paper, setPaper] = useState<Paper>('24x36');
  const [across, setAcross] = useState(3);
  const [who, setWho] = useState<Who>('all');
  const [from, setFrom] = useState(chosen || store.me || store.family.person[0]?.id || '');
  const [picked, setPicked] = useState<Set<string>>(() => new Set(store.family.person.map((person) => person.id)));
  const [search, setSearch] = useState('');
  const [hide, setHide] = useState(store.canEdit && store.mode !== 'sample');
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const people = useMemo(() => {
    if (who === 'choose') return picked;
    if (who === 'below') return withPartners(store.family, new Set([from, ...descendantsOf(index, from)]));
    if (who === 'above') return new Set([from, ...ancestorsOf(index, from)]);
    return new Set(index.people.keys());
  }, [who, picked, from, index, store.family]);
  const made = useMemo(() => {
    if (!people.size) return null;
    const part = subsetFamily(store.family, people);
    const safe = hide ? redactLiving(part) : part;
    const partIndex = indexFamily(safe);
    const river = layoutRiver(safe, { dryBeds: who === 'all' });
    const years = `${Math.floor(Math.min(...river.bands.map((band) => band.from)))} to ${Math.floor(river.now)}`;
    const count = safe.person.length;
    const options = { title: title.trim() || store.family.name, subtitle: `${count.toLocaleString('en-US')} ${count === 1 ? 'person' : 'people'}, ${years}` };
    return { art: posterSvg(partIndex, river, options), options, river, index: partIndex, count };
  }, [people, store.family, hide, title, who]);

  const size = PAPERS[paper];
  const wide = Boolean(made && made.art.width > made.art.height);
  const page = !size.sheet && wide ? { width: size.height, height: size.width } : { width: size.width, height: size.height };
  const cut = made && size.sheet ? cutSheets(made.art, page, across) : null;

  useEffect(() => {
    document.body.classList.add('printing');
    return () => document.body.classList.remove('printing');
  }, []);

  const list = useMemo(() => searchPeople(index, search), [index, search]);
  const view = made ? `${made.art.x} ${made.art.y} ${made.art.width} ${made.art.height}` : '0 0 1 1';
  return (
    <section aria-label='Print the river' className='absolute inset-0 z-30 flex flex-col overflow-y-auto bg-background md:flex-row md:overflow-hidden'>
      <div className='shrink-0 border-b border-border p-5 md:w-[22.5rem] md:overflow-y-auto md:border-r md:border-b-0'>
        <div className='flex items-start justify-between gap-3'>
          <h2 ref={heading} tabIndex={-1} className='font-heading text-[1.75rem] leading-tight outline-none'>
            Take it to the reunion
          </h2>
          <Button variant='outline' size='sm' onClick={onClose}>
            Close
          </Button>
        </div>
        <div className='mt-5 grid gap-5'>
          <TextField label='Title' value={title} onValue={setTitle} maxLength={80} autoComplete='off' />
          <SelectField<Paper> label='Paper' value={paper} onValue={setPaper} options={(Object.keys(PAPERS) as Paper[]).map((key) => [key, PAPERS[key].name] as const)} />
          {size.sheet ? (
            <SelectField label='How wide' value={String(across)} onValue={(value) => setAcross(Number(value))} options={[1, 2, 3, 4, 5, 6].map((n) => [String(n), `${n} ${n === 1 ? 'sheet' : 'sheets'} across`] as const)} hint={cut ? `${cut.sheets.length} ${cut.sheets.length === 1 ? 'sheet' : 'sheets'} in total, about ${Math.round((made!.art.width * cut.scale) * 10) / 10} × ${Math.round(made!.art.height * cut.scale * 10) / 10} in once taped.` : undefined} />
          ) : null}
          <SelectField<Who>
            label='Who is on it'
            value={who}
            onValue={setWho}
            options={[
              ['all', 'Everyone'],
              ['below', '1 person and everyone after them'],
              ['above', '1 person and everyone before them'],
              ['choose', 'Only the people I choose']
            ]}
          />
          {who === 'below' || who === 'above' ? <SelectField label='Starting from' value={from} onValue={setFrom} options={[...index.people.values()].map((person) => [person.id, `${fullName(person)}${lifespan(index, person.id) ? ` (${lifespan(index, person.id)})` : ''}`] as const)} /> : null}
          {who === 'choose' ? (
            <fieldset className='grid gap-2'>
              <legend className='mb-1.5 text-sm font-medium'>{people.size} chosen</legend>
              <div className='flex gap-4 text-sm'>
                <button type='button' className='link' onClick={() => setPicked(new Set(index.people.keys()))}>
                  All
                </button>
                <button type='button' className='link' onClick={() => setPicked(new Set())}>
                  None
                </button>
              </div>
              <TextField label='Filter the list' type='search' value={search} onValue={setSearch} autoComplete='off' />
              <ul className='max-h-60 overflow-auto border border-border'>
                {list.map((id) => (
                  <li key={id} className='border-b border-rule last:border-0'>
                    <label className='flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent'>
                      <Checkbox
                        checked={picked.has(id)}
                        onCheckedChange={(on) => {
                          const next = new Set(picked);
                          if (on === true) next.add(id);
                          else next.delete(id);
                          setPicked(next);
                        }}
                      />
                      <span className='mr-auto'>{fullName(index.people.get(id))}</span>
                      <span className='text-muted-foreground tabular-nums'>{lifespan(index, id)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : null}
          {store.canEdit ? (
            <label className='flex items-start gap-3 text-sm'>
              <Checkbox className='mt-0.5' checked={hide} onCheckedChange={(value) => setHide(value === true)} />
              <span>Show living people only as “Living”</span>
            </label>
          ) : null}
          <div className='grid gap-3'>
            <Button size='lg' disabled={!made} onClick={() => window.print()}>
              Print or save as PDF
            </Button>
            <Button
              variant='outline'
              disabled={!made || busy}
              onClick={async () => {
                if (!made) return;
                setBusy(true);
                try {
                  const file = posterSvg(made.index, made.river, { ...made.options, fontCss: await fontCss() });
                  saveFile(`${fileName(made.options.title)}.svg`, 'image/svg+xml', file.svg);
                } catch {
                  toast('The poster file could not be made. Try again.');
                }
                setBusy(false);
              }}
            >
              {busy ? 'Drawing the file…' : 'Download for a print shop (SVG)'}
            </Button>
            <p className='field-note'>In the print window, choose “Actual size” and no margins. Every line stays sharp at any size.</p>
          </div>
        </div>
      </div>
      <div className='grid min-h-[60vh] flex-1 place-items-center bg-muted p-4 md:min-h-0 md:overflow-hidden md:p-8'>
        {made ? (
          <svg viewBox={cut ? `${made.art.x - 4} ${made.art.y - 4} ${Math.max(made.art.width, ...cut.sheets.map((sheet) => sheet.x + sheet.width)) + 8} ${Math.max(made.art.height, ...cut.sheets.map((sheet) => sheet.y + sheet.height)) + 8}` : view} className='h-full max-h-[80vh] w-full md:max-h-full' role='img' aria-label={`Preview of the poster with ${made.count} people`}>
            <g dangerouslySetInnerHTML={{ __html: withIds(made.art.body, 'see-') }} />
            {cut?.sheets.map((sheet) => (
              <g key={sheet.name} fill='none'>
                <rect x={made.art.x + sheet.x} y={made.art.y + sheet.y} width={sheet.width} height={sheet.height} stroke={config.colors.line} strokeWidth='2.5' strokeDasharray='10 7' />
                <text x={made.art.x + sheet.x + sheet.width / 2} y={made.art.y + sheet.y + sheet.height / 2 + 16} textAnchor='middle' fontSize='44' fill={config.colors.line} fontFamily={config.fonts.interface} stroke='#fff' strokeWidth='8' paintOrder='stroke'>
                  {sheet.name}
                </text>
              </g>
            ))}
          </svg>
        ) : (
          <p className='text-[0.9375rem]'>Choose at least 1 person.</p>
        )}
      </div>
      {made
        ? createPortal(
            <div className='print-root'>
              <style>{`@page { size: ${page.width}in ${page.height}in; margin: 0 }`}</style>
              {cut ? (
                <>
                  <svg width='0' height='0' style={{ position: 'absolute' }} aria-hidden='true'>
                    <symbol id='poster-art' viewBox={view} overflow='visible' dangerouslySetInnerHTML={{ __html: withIds(made.art.body, 'ink-') }} />
                  </svg>
                  {cut.sheets.map((sheet) => {
                    return (
                      <div key={sheet.name} className='print-sheet' style={{ position: 'relative', width: `${page.width}in`, height: `${page.height - 0.01}in` }}>
                        <svg viewBox={`${made.art.x + sheet.x} ${made.art.y + sheet.y} ${sheet.width} ${sheet.height}`} style={{ position: 'absolute', left: '0.4in', top: '0.4in', width: `${page.width - 0.8}in`, height: `${page.height - 0.8}in`, overflow: 'hidden' }}>
                          <use href='#poster-art' x={made.art.x} y={made.art.y} width={made.art.width} height={made.art.height} />
                        </svg>
                        <svg viewBox={`0 0 ${page.width} ${page.height}`} style={{ position: 'absolute', inset: 0, width: `${page.width}in`, height: `${page.height}in` }}>
                          <path d={`M.4 .1V.3M.1 .4H.3M${page.width - 0.4} .1V.3M${page.width - 0.1} .4H${page.width - 0.3}M.4 ${page.height - 0.1}V${page.height - 0.3}M.1 ${page.height - 0.4}H.3M${page.width - 0.4} ${page.height - 0.1}V${page.height - 0.3}M${page.width - 0.1} ${page.height - 0.4}H${page.width - 0.3}`} stroke='#15181a' strokeWidth='.008' />
                          <text x={page.width / 2} y={page.height - 0.16} fontSize='.13' textAnchor='middle' fontFamily={config.fonts.interface}>
                            Sheet {sheet.name}. Trim to the marks and overlap by 0.4 in.
                          </text>
                        </svg>
                      </div>
                    );
                  })}
                </>
              ) : (
                <div className='print-sheet' style={{ width: `${page.width}in`, height: `${page.height - 0.01}in` }}>
                  <svg viewBox={view} style={{ display: 'block', width: '100%', height: '100%' }} dangerouslySetInnerHTML={{ __html: withIds(made.art.body, 'ink-') }} />
                </div>
              )}
            </div>,
            document.body
          )
        : null}
    </section>
  );
}
