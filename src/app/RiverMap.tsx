// The river on screen. The page scrolls like a long map sheet; only the part
// in view is drawn, so 1,000 people move as easily as 10.

import { memo, startTransition, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { config } from '~/config';
import { ageAt, formatAge } from '~/domain/dates';
import { crossingsOf, linkShapes, regionKeys, shapeOf, traceLine, type LinkShape, type Shape } from '~/domain/draw';
import { ancestorsOf, birthText, descendantsOf, fullName, lifespan, partnerIn, yearFrom, type Index } from '~/domain/family';
import { bandAt, yOf, type Band, type River } from '~/domain/layout';
import { LIVING_NAME } from '~/domain/privacy';
import type { Relation } from '~/domain/kin';
import { above, acrossZoom, AXIS, besides, FOOT, introFits, introShows, SIDE, wholeZoom } from './fit';
import { reducedMotion } from './motion';
import { useMovingRiver, type Painting } from './moving';

export type DrySpot = { childId: string; parentId: string };
export type MapHandle = {
  /** Brings a person into view, and optionally moves keyboard focus there. */
  show: (id: string, focus?: boolean) => void;
  /** Zooms out just enough to see everyone on the way between 2 people. */
  showWay: (ids: string[]) => void;
  zoomBy: (factor: number) => void;
  fit: () => void;
};
type Props = {
  ref?: Ref<MapHandle>;
  index: Index;
  river: River;
  chosen: string;
  relation: Relation | null;
  picking: boolean;
  year: number | null;
  onYear: (year: number, done: boolean) => void;
  onChoose: (id: string) => void;
  onDry: (spot: DrySpot) => void;
  title: ReactNode;
  /** The same, in 1 or 2 lines, whenever the river is smaller than at first. */
  shortTitle: ReactNode;
  footer?: ReactNode;
  /** Buttons that sit on the river around the chosen person. */
  onAdd?: (kind: 'parent' | 'partner' | 'child' | 'sibling') => void;
  /** Rendered beside the chosen person, such as a form with 2 fields. */
  popover?: ReactNode;
  popoverAt?: string;
  /** Pixels on the right that a panel covers. */
  inset?: number;
  /** A panel takes part of the height, as on phones. */
  below?: boolean;
};

export function fillFor(keys: { region: string; fill: number }[], region: string): string {
  const key = keys.find((item) => item.region === region);
  return key ? config.colors.regions[key.fill]! : region ? 'url(#hatch)' : config.colors.paper;
}

type View = { left: number; top: number; width: number; height: number };

export function RiverMap({ ref, index, river: target, chosen, relation, picking, year, onYear, onChoose, onDry, title, shortTitle, footer, onAdd, popover, popoverAt, inset = 0, below = false }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const place = useRef<Painting['place']['current']>({ zoom: 1, padTop: 0, padLeft: () => 0 });
  const fill = useRef<Painting['fill']['current']>({ of: () => ({ water: config.colors.paper, ink: config.colors.ink, bank: 0.9 }) });
  const name = useRef<Painting['name']['current']>(() => null);
  const [painting] = useState<Painting>(() => ({ canvas, scroller, place, fill, name }));
  const lit = useMemo(() => {
    if (relation && relation.path.length > 1) return new Set(relation.path);
    if (!chosen || !index.people.has(chosen)) return null;
    const set = new Set([chosen, ...ancestorsOf(index, chosen), ...descendantsOf(index, chosen)]);
    for (const band of target.bands) if (band.dryFor && set.has(band.dryFor.childId) && !descendantsOf(index, chosen).has(band.dryFor.childId)) set.add(band.id);
    return set;
  }, [relation, chosen, index, target]);
  const { river, painted } = useMovingRiver(target, lit, painting);
  const titleRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [ownZoom, setZoom] = useState(1);
  // While set, the zoom follows the window, so the whole river stays in view.
  const [whole, setWhole] = useState(false);
  const [view, setView] = useState<View>({ left: 0, top: 0, width: 1440, height: 900 });
  const [titleBox, setTitleBox] = useState({ width: 420, height: 260 });
  /** Where the sheet has been moved to, as far as the title needs to know. */
  const [moved, setMoved] = useState({ left: 0, top: 0 });
  const [firstZoom, setFirstZoom] = useState(0);
  const [current, setCurrent] = useState('');

  const keys = useMemo(() => regionKeys(target), [target]);
  const small = view.width < 640;
  const seenWidth = whole ? view.width - inset : view.width;
  const full = !whole && introFits({ zoom: ownZoom, first: firstZoom, width: view.width - inset, small, below });
  const titleTop = full ? 24 : 14;
  const titleSpot = useMemo(() => ({ ...titleBox, top: titleTop }), [titleBox, titleTop]);
  const fitted = useMemo(() => (whole ? wholeZoom(target, { width: seenWidth, height: view.height }, titleSpot, small) : 0), [whole, target, seenWidth, view.height, titleSpot, small]);
  const zoom = whole ? fitted : ownZoom;
  const worldWidth = (river.right - river.left) * zoom;
  const sheet = Math.max(seenWidth, worldWidth + AXIS + SIDE);
  // A river wider than the window can be moved sideways, so all of it runs
  // below the title, and the title stays where it is.
  const pinned = small || (!whole && worldWidth + AXIS + SIDE > view.width + 1);
  const padFor = (some: River) => besides(some, zoom, seenWidth);
  const padLeft = padFor(river);
  // A panel covers the edge of the map. Room to scroll keeps everything in reach.
  const total = sheet + inset;
  const padTop = useMemo(() => above(target, zoom, padLeft, titleSpot, pinned, whole), [target, titleSpot, padLeft, zoom, pinned, whole]);
  const bottom = yOf(river, river.maxYear) * zoom;
  const height = Math.floor(padTop + bottom + FOOT);
  const X = useCallback((x: number) => (x - river.left) * zoom + padLeft, [river.left, zoom, padLeft]);
  const Y = useCallback((value: number) => yOf(river, value) * zoom + padTop, [river, zoom, padTop]);

  const geometry = useRef({ zoom, padLeft, padTop });
  // First look: everything fits across on a big screen, and names stay
  // readable on a small one, with the source of the river in view.
  const placed = useRef(false);
  const fitZoom = useCallback((width: number) => acrossZoom(target, width), [target]);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const measure = () => {
      setView((old) => (old.width === box.clientWidth && old.height === box.clientHeight ? old : { ...old, width: box.clientWidth, height: box.clientHeight }));
      const title = titleRef.current;
      if (title) setTitleBox((old) => (old.width === title.offsetWidth && old.height === title.offsetHeight ? old : { width: title.offsetWidth, height: title.offsetHeight }));
    };
    if (!placed.current) {
      placed.current = true;
      const start = Math.max(0.86, fitZoom(box.clientWidth));
      setZoom(start);
      setFirstZoom(start);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (titleRef.current) observer.observe(titleRef.current);
    return () => observer.disconnect();
  }, [fitZoom, full]);

  const centered = useRef(false);
  useEffect(() => {
    const box = scroller.current;
    if (!box || centered.current || !target.bands.length || view.width !== box.clientWidth || geometry.current.padLeft !== padLeft) return;
    centered.current = true;
    if (box.scrollWidth <= box.clientWidth + 4) return;
    const first = target.bands.reduce((a, b) => (b.from < a.from ? b : a));
    box.scrollLeft = X(bandAt(target, first, first.from + 2)?.mid ?? 0) - box.clientWidth / 2;
  }, [target, X, zoom, view.width, padLeft]);

  // Redraw only after moving some way, with a generous margin around the view.
  const pending = useRef(0);
  const onScroll = useCallback(() => {
    if (pending.current) return;
    pending.current = requestAnimationFrame(() => {
      pending.current = 0;
      const box = scroller.current;
      if (!box) return;
      // Past the title, more scrolling changes nothing for it.
      const left = Math.min(40, box.scrollLeft);
      const top = Math.min(40, box.scrollTop);
      setMoved((old) => (old.left === left && old.top === top ? old : { left, top }));
      // In a transition, so building new streams never holds up the scrolling.
      startTransition(() => setView((old) => (Math.abs(old.left - box.scrollLeft) > 200 || Math.abs(old.top - box.scrollTop) > 200 || (!box.scrollTop && old.top) ? { ...old, left: box.scrollLeft, top: box.scrollTop } : old)));
    });
  }, []);

  const zoomAt = useCallback((next: number, atX?: number, atY?: number) => {
    const box = scroller.current;
    if (!box) return;
    const clean = Math.min(3, Math.max(0.12, next));
    const px = atX ?? box.clientWidth / 2;
    const py = atY ?? box.clientHeight / 2;
    anchor.current = { x: (box.scrollLeft + px - geometry.current.padLeft) / geometry.current.zoom, y: (box.scrollTop + py - geometry.current.padTop) / geometry.current.zoom, px, py };
    setZoom(clean);
    setWhole(false);
  }, []);
  const anchor = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const settle = useCallback(() => {
    const box = scroller.current;
    const hold = anchor.current;
    if (!box || !hold) return;
    anchor.current = null;
    const now = geometry.current;
    box.scrollLeft = hold.x * now.zoom + now.padLeft - hold.px;
    box.scrollTop = hold.y * now.zoom + now.padTop - hold.py;
  }, []);
  useLayoutEffect(() => {
    const before = geometry.current;
    const box = scroller.current;
    geometry.current = { zoom, padLeft, padTop };
    if (whole) box?.scrollTo(0, 0);
    else if (anchor.current) settle();
    // The title grew or shrank above the river. Keep the water still.
    else if (box?.scrollTop && before.zoom === zoom && before.padTop !== padTop) box.scrollTop += padTop - before.padTop;
  }, [zoom, padLeft, padTop, whole, settle]);
  // On a phone a panel takes half the height. The river keeps its size then,
  // so the person just tapped doesn't shrink away.
  useLayoutEffect(() => {
    if (!whole || !below) return;
    setZoom(geometry.current.zoom);
    setWhole(false);
  }, [whole, below]);

  // Adding someone older moves the top of the sheet. Keep the view still.
  const minYear = useRef(target.minYear);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && minYear.current !== target.minYear) box.scrollTop += (minYear.current - target.minYear) * target.yearHeight * geometry.current.zoom;
    minYear.current = target.minYear;
  }, [target]);

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = box.getBoundingClientRect();
      zoomAt(geometry.current.zoom * Math.exp(-event.deltaY * 0.0085), event.clientX - rect.left, event.clientY - rect.top);
    };
    let spread = 0;
    let startZoom = 1;
    const distance = (touches: TouchList) => Math.hypot(touches[0]!.clientX - touches[1]!.clientX, touches[0]!.clientY - touches[1]!.clientY);
    const touchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      spread = distance(event.touches);
      startZoom = geometry.current.zoom;
    };
    const touchMove = (event: TouchEvent) => {
      if (event.touches.length !== 2 || !spread) return;
      event.preventDefault();
      const rect = box.getBoundingClientRect();
      zoomAt((startZoom * distance(event.touches)) / spread, (event.touches[0]!.clientX + event.touches[1]!.clientX) / 2 - rect.left, (event.touches[0]!.clientY + event.touches[1]!.clientY) / 2 - rect.top);
    };
    box.addEventListener('wheel', wheel, { passive: false });
    box.addEventListener('touchstart', touchStart, { passive: true });
    box.addEventListener('touchmove', touchMove, { passive: false });
    return () => {
      box.removeEventListener('wheel', wheel);
      box.removeEventListener('touchstart', touchStart);
      box.removeEventListener('touchmove', touchMove);
    };
  }, [zoomAt]);

  const covered = useRef(inset);
  covered.current = inset;
  const show = useCallback(
    (id: string, focus = false) => {
      const box = scroller.current;
      const band = target.byId.get(id);
      if (!box || !band) return;
      const { zoom: z, padLeft: pl, padTop: pt } = geometry.current;
      const x = ((bandAt(target, band, Math.min(band.to, band.from + 5))?.mid ?? 0) - target.left) * z + pl;
      const y = yOf(target, band.from) * z + pt;
      // Move only as far as needed, so the map doesn't jump around under the reader.
      const wide = box.clientWidth - covered.current;
      const seenX = x > box.scrollLeft + AXIS + 50 && x < box.scrollLeft + wide - 110;
      const seenY = y > box.scrollTop + 60 && y < box.scrollTop + box.clientHeight * 0.55;
      box.scrollTo({ left: seenX ? box.scrollLeft : x - wide / 2, top: seenY ? box.scrollTop : y - Math.min(200, box.clientHeight * 0.3), behavior: reducedMotion() ? 'auto' : 'smooth' });
      if (focus) {
        setCurrent(id);
        requestAnimationFrame(() => svgRef.current?.querySelector<SVGGElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }));
      }
    },
    [target]
  );
  useImperativeHandle(
    ref,
    () => ({
      show,
      showWay: (ids) => {
        const box = scroller.current;
        const bands = ids.map((id) => target.byId.get(id)).filter((band) => band !== undefined);
        if (!box || !bands.length) return;
        const spots = bands.map((band) => bandAt(target, band, Math.min(band.to, band.from + 4))?.mid ?? 0);
        const x = [Math.min(...spots) - 70, Math.max(...spots) + 70] as const;
        const y = [Math.min(...bands.map((band) => yOf(target, band.from))) - 20, Math.max(...bands.map((band) => yOf(target, Math.min(band.to, band.from + 22)))) + 20] as const;
        const wide = box.clientWidth - covered.current - AXIS;
        const next = Math.min(1.1, Math.max(0.34, Math.min(wide / (x[1] - x[0]), (box.clientHeight - 40) / (y[1] - y[0]))));
        anchor.current = { x: (x[0] + x[1]) / 2 - target.left, y: (y[0] + y[1]) / 2, px: AXIS + wide / 2, py: box.clientHeight / 2 };
        setWhole(false);
        if (next === geometry.current.zoom) settle();
        else setZoom(next);
      },
      zoomBy: (factor) => zoomAt(geometry.current.zoom * factor),
      fit: () => {
        anchor.current = null;
        setWhole(true);
      }
    }),
    [show, zoomAt, target, settle]
  );


  const links = useMemo(() => linkShapes(river), [river]);
  const crossings = useMemo(() => crossingsOf(target, linkShapes(target)), [target]);
  // Shapes are worked out once per layout, and only when they come into view.
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const shapes = useMemo(() => new Map<string, Shape>(), [river, index]);
  const shape = (band: Band) => {
    let made = shapes.get(band.id);
    if (!made) shapes.set(band.id, (made = shapeOf(river, band, index, crossings.get(band.id))));
    return made;
  };
  const margin = 560;
  const world = {
    left: (view.left - margin - padLeft) / zoom + river.left,
    right: (view.left + view.width + margin - padLeft) / zoom + river.left,
    top: (view.top - margin - padTop) / zoom,
    bottom: (view.top + view.height + margin - padTop) / zoom
  };
  const focusId = target.byId.has(current) ? current : target.byId.has(chosen) ? chosen : oldest(target);
  const visible = river.bands.filter((band) => {
    if (band.id === focusId) return true;
    const y1 = band.first * river.step * river.yearHeight;
    const y2 = y1 + band.x.length * river.step * river.yearHeight;
    if (y2 < world.top || y1 > world.bottom) return false;
    const mid = band.x[band.x.length >> 1]!;
    return Math.max(mid, band.x[0]!) + 160 > world.left && Math.min(mid, band.x[0]!) - 160 < world.right;
  });
  place.current = { zoom, padTop, padLeft: padFor };
  const colorOf: Painting['fill']['current']['of'] = (id, region) => {
    const pale = Boolean(lit && !lit.has(id));
    const color = pale ? config.colors.pale : fillFor(keys, region);
    return { water: color.startsWith('url') ? '#f1f1f1' : color, ink: pale ? config.colors.paleInk : config.colors.ink, bank: id === chosen ? 2.6 : 0.9 };
  };
  fill.current = { of: colorOf };
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const settled = useMemo(() => new Map<string, Shape>(), [target, index]);
  name.current = (id) => {
    const band = target.byId.get(id);
    if (!band) return null;
    let made = settled.get(id);
    if (!made) settled.set(id, (made = shapeOf(target, band, index, crossings.get(id))));
    return made.label && { label: made.label, top: made.top, ink: lit && !lit.has(id) ? '#5f6865' : config.colors.ink };
  };
  const trace = useMemo(() => (relation && relation.path.length > 1 ? traceLine(target, relation.path, relation.steps) : ''), [relation, target]);

  const move = (event: React.KeyboardEvent, id: string) => {
    const band = target.byId.get(id);
    if (!band) return;
    const parents = (index.parentsOf.get(id) ?? []).map((link) => link.parentId);
    const children = (index.childrenOf.get(id) ?? []).map((link) => link.childId);
    const partners = (index.unionsOf.get(id) ?? []).map((union) => partnerIn(union, id)).filter(Boolean);
    const beside = (step: number) => {
      const at = target.order.indexOf(id);
      for (let i = at + step; i >= 0 && i < target.order.length; i += step) {
        const other = target.byId.get(target.order[i]!);
        if (other && other.from < band.to && other.to > band.from) return other.id;
      }
      return '';
    };
    let next = '';
    if (event.key === 'ArrowUp') next = parents[0] ?? `dry:${id}`;
    else if (event.key === 'ArrowDown') next = children[0] ?? '';
    else if (event.key === 'ArrowLeft') next = beside(-1);
    else if (event.key === 'ArrowRight') next = beside(1);
    else if (event.key === 'p') next = partners[0] ?? '';
    else if (event.key === 'Home') next = oldest(target);
    else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (band.dryFor) onDry(band.dryFor);
      else onChoose(id);
      setCurrent(id);
      // Someone using the keyboard goes on reading in the panel. Escape brings them back.
      setTimeout(() => document.querySelector<HTMLElement>('[data-side]')?.focus(), 60);
      return;
    } else return;
    event.preventDefault();
    if (next && target.byId.has(next)) show(next, true);
  };

  // Stable handlers, so streams that didn't change aren't drawn again.
  const act = useRef({ move, open: (id: string) => onChoose(id) });
  act.current = {
    move,
    open: (id) => {
      const spot = target.byId.get(id)?.dryFor;
      setCurrent(id);
      if (spot) onDry(spot);
      else onChoose(id);
    }
  };
  const press = useCallback((id: string) => act.current.open(id), []);
  const key = useCallback((event: React.KeyboardEvent, id: string) => act.current.move(event, id), []);

  const every = [10, 20, 50, 100].find((years) => years * river.yearHeight * zoom >= 34) ?? 100;
  const decades: number[] = [];
  for (let value = Math.ceil(river.minYear / every) * every; value <= river.maxYear; value += every) decades.push(value);
  const titleLeft = small ? 20 : AXIS + 6;
  const scrolls = small && full;
  const shown = introShows(
    { left: titleLeft, top: titleTop, ...titleBox },
    { left: pinned ? 0 : moved.left ? titleLeft + 1 : 0, top: scrolls ? 0 : moved.top, width: view.width - inset, height: scrolls ? Infinity : view.height },
    year === null ? null : Y(year)
  );
  // On a phone the years stand under the title, not beside it.
  const clear = (value: number) => !small || !shown || Y(value) - 12 > titleTop + titleBox.height;
  const chosenBand = chosen && !relation ? river.byId.get(chosen) : undefined;
  const popoverBand = river.byId.get(popoverAt || chosen);

  return (
    <div ref={scroller} onScroll={onScroll} className='river-scroll relative h-full w-full bg-background print:hidden' data-river-scroll='' tabIndex={-1}>
      <div className={`left-0 z-[8] h-0 w-0 ${pinned ? 'sticky' : 'absolute top-0'}`}>
        <div ref={titleRef} data-title={shown ? 'shown' : 'aside'} className={`absolute bg-background transition-opacity duration-150 focus-within:opacity-100 motion-reduce:transition-none ${shown ? '' : 'pointer-events-none opacity-0'} ${full ? 'w-[min(25rem,calc(100vw-3rem))]' : 'w-max max-w-[min(25rem,calc(100vw-2.5rem))]'}`} style={{ left: titleLeft, top: titleTop }}>
          {full ? title : shortTitle}
        </div>
      </div>
      <div className='relative' style={{ width: total, height }}>
        <svg ref={svgRef} width={total} height={height} className='absolute inset-0 block' role='group' aria-label={`The river of ${index.family.name}`} aria-describedby='river-keys'>
          <defs>
            <pattern id='hatch' width='6' height='6' patternUnits='userSpaceOnUse' patternTransform='rotate(45)'>
              <rect width='6' height='6' fill={config.colors.paper} />
              <path d='M0 0V6' stroke={config.colors.ink} strokeWidth='.7' strokeOpacity='.42' />
            </pattern>
          </defs>
          {decades.map((value) => (
            <path key={value} d={`M${AXIS - 8} ${Math.round(Y(value)) + 0.5}H${total}`} stroke='#c5ccc9' strokeWidth='1' />
          ))}
          <g transform={`translate(${padLeft - river.left * zoom} ${padTop}) scale(${zoom})`} data-picking={picking || undefined} opacity={painted ? 0 : undefined}>
            {visible.map((band) => (
              <Stream
                key={band.id}
                shape={shape(band)}
                fills={shape(band).parts.map((part) => fillFor(keys, part.region)).join('|')}
                label={band.dryFor ? `${dryName(index, band.dryFor)}. Fill in.` : `${fullName(index.people.get(band.id))}, ${lifespan(index, band.id) || 'dates not known'}`}
                state={band.id === chosen || relation?.path[relation.path.length - 1] === band.id ? 'chosen' : lit && !lit.has(band.id) ? 'pale' : 'plain'}
                focusable={band.id === focusId}
                hint={!band.dryFor && (shape(band).label?.size ?? 0) * zoom < 7.4}
                onChoose={press}
                onKey={key}
              />
            ))}
            {links.map((link) => (
              <LinkLine key={link.id} link={link} fill={fillFor(keys, link.region)} pale={Boolean(lit && !(lit.has(link.from) && lit.has(link.to)))} />
            ))}
            {visible.map((band) => {
              const { label, dry } = shape(band);
              if (dry && band.dryFor && index.people.get(band.dryFor.childId)?.given === LIVING_NAME) return null;
              if (dry && band.dryFor && zoom >= 0.7) return <DryLabel key={band.id} shape={shape(band)} text={dryName(index, band.dryFor)} right={dryOnRight(target, band)} />;
              if (!label || label.size * zoom < 7.4) return null;
              return <StreamName key={band.id} id={band.id} label={label} state={lit && !lit.has(band.id) ? 'pale' : 'plain'} />;
            })}
            {trace ? (
              <g key={trace} aria-hidden='true'>
                <path className='trace-line trace-case' d={trace} pathLength={1} />
                <path className='trace-line' d={trace} pathLength={1} />
              </g>
            ) : null}
          </g>
          {year !== null ? <YearMarks index={index} river={river} bands={visible} year={year} X={X} y={Y(year)} width={total} /> : null}
        </svg>
        <canvas ref={canvas} aria-hidden='true' className='pointer-events-none sticky top-0 left-0 z-[4] block' style={{ width: view.width, height: view.height, marginBottom: -view.height, visibility: painted ? 'visible' : 'hidden' }} />
        <div className='pointer-events-none sticky left-0 z-[9] h-0 w-0' aria-hidden='true'>
          {decades.filter(clear).map((value) => (
            <span key={value} className='map-halo absolute left-3 -translate-y-1/2 bg-background px-1 font-heading text-[0.9375rem] leading-5' style={{ top: Y(value) }}>
              {value}
            </span>
          ))}
        </div>
        {year !== null ? <YearHandle year={year} river={target} y={Y(year)} alive={aliveIn(index, target, year).filter((id) => !maybeGone(index, target, id, year)).length} width={view.width} scroller={scroller} yearAt={(y) => target.minYear + (y - padTop) / zoom / target.yearHeight} onYear={onYear} /> : null}
        {chosenBand && onAdd && !popover && !picking && year === null ? <AddButtons band={chosenBand} river={river} X={X} Y={Y} onAdd={onAdd} /> : null}
        {popover && popoverBand ? (
          <div
            className='absolute z-20 hidden w-80 md:block'
            style={{
              top: Math.min(Y(popoverBand.from) + 34, (scroller.current?.scrollTop ?? view.top) + view.height - 410),
              left: Math.max(view.left + AXIS, Math.min(X(bandAt(river, popoverBand, popoverBand.from + 1)?.right ?? 0) + 24, (scroller.current?.scrollLeft ?? view.left) + view.width - inset - 340))
            }}
          >
            {popover}
          </div>
        ) : null}
      </div>
      {footer && !whole ? <div className='sticky left-0' style={{ width: view.width }}>{footer}</div> : null}
      <p id='river-keys' className='sr-only'>
        Use the arrow keys to move: up to a parent, down to a child, left and right to the streams beside it, and P to a partner. Press Enter to open a person. The List view has the same people as a nested list.
      </p>
    </div>
  );
}

/** Where the keyboard enters the river: its source. */
function oldest(river: River): string {
  let first: Band | undefined;
  for (const band of river.bands) if (!band.dry && (!first || band.from < first.from)) first = band;
  return first?.id ?? '';
}

export function dryName(index: Index, spot: DrySpot): string {
  const known = index.people.get(spot.parentId);
  if (index.people.get(spot.childId)?.given === LIVING_NAME) return 'A parent nobody has named';
  const child = index.people.get(spot.childId)?.given.split(' ')[0] || 'this person';
  const role = known?.sex === 'female' ? 'father' : known?.sex === 'male' ? 'mother' : 'other parent';
  return `Who was ${child}${/s$/.test(child) ? "'" : "'s"} ${role}?`;
}

const Stream = memo(
  function Stream({ shape, fills, label, state, focusable, hint, onChoose, onKey }: { shape: Shape; fills: string; label: string; state: string; focusable: boolean; hint: boolean; onChoose: (id: string) => void; onKey: (event: React.KeyboardEvent, id: string) => void }) {
    const pale = state === 'pale';
    const colors = fills.split('|');
    return (
      <g className='stream' role='button' aria-label={label} aria-pressed={state === 'chosen'} data-id={shape.id} data-state={state} tabIndex={focusable ? 0 : -1} onClick={() => onChoose(shape.id)} onKeyDown={(event) => onKey(event, shape.id)}>
        {hint ? <title>{label}</title> : null}
        <path className='halo' d={shape.outline} />
        {shape.dry ? (
          <path className='drybed' d={shape.outline} />
        ) : (
          <>
            {shape.parts.map((part, n) => (
              <path key={n} className='water' d={part.d} style={{ fill: pale ? config.colors.pale : colors[n] }} />
            ))}
            {shape.flow ? <path className='flow' d={shape.flow} /> : null}
            <path className='bank' d={`${shape.banks}${shape.changes}${shape.endUnsure ? '' : shape.end}`} />
            <path className={shape.capUnsure ? 'bank dashed' : 'bank'} d={shape.cap} />
            {shape.endUnsure && shape.end ? <path className='bank dashed' d={shape.end} /> : null}
            {shape.lock ? <path className='bank' d={shape.lock} /> : null}
          </>
        )}
      </g>
    );
  }
);

const StreamName = memo(function StreamName({ id, label, state }: { id: string; label: NonNullable<Shape['label']>; state: string }) {
  const path = `name-${id}`;
  return (
    <>
      <path id={path} d={label.d} fill='none' />
      <text className='stream-name' data-state={state} fontSize={label.size} dy={label.size * 0.32}>
        <textPath href={`#${path}`} startOffset='8'>
          {label.text}
          {label.dates ? (
            <tspan className='stream-dates' fontSize={label.size * 0.8} dx={label.size * 0.6}>
              {label.dates}
            </tspan>
          ) : null}
        </textPath>
      </text>
    </>
  );
});

/** The known parent is on 1 side of a dry bed, so its question goes on the other. */
function dryOnRight(river: River, band: Band): boolean {
  const known = river.byId.get(band.dryFor!.parentId);
  return Boolean(known) && river.order.indexOf(band.id) > river.order.indexOf(known!.id);
}

function DryLabel({ shape, text, right }: { shape: Shape; text: string; right: boolean }) {
  return (
    <text className='stream-name map-halo' fontSize='11.5' x={right ? shape.right + 8 : shape.left - 6} y={shape.top + 26} textAnchor={right ? 'start' : 'end'} style={{ strokeWidth: 3 }}>
      {text}
    </text>
  );
}

function LinkLine({ link, fill, pale }: { link: LinkShape; fill: string; pale: boolean }) {
  const ink = pale ? config.colors.paleInk : config.colors.ink;
  return (
    <g fill='none'>
      <title>{link.text}</title>
      <path d={link.d} stroke={config.colors.paper} strokeWidth='8' />
      {link.reason === 'far-parents' ? (
        <>
          <path d={link.d} stroke={ink} strokeWidth='6' />
          <path d={link.d} stroke={pale ? config.colors.pale : fill} strokeWidth='4.4' />
        </>
      ) : (
        <path d={link.d} stroke={ink} strokeWidth='1.2' strokeDasharray={link.kind === 'partner' ? '7 3' : '2 3'} />
      )}
    </g>
  );
}

export function aliveIn(index: Index, river: River, year: number): string[] {
  const alive: string[] = [];
  for (const band of river.bands) if (!band.dry && band.from < year + 1 && (band.living ? year <= river.now : band.to >= year)) alive.push(band.id);
  return alive.filter((id) => index.people.has(id));
}
/** Nobody wrote down when this person died, and the year is past their last record. */
export function maybeGone(index: Index, river: River, id: string, year: number): boolean {
  const band = river.byId.get(id);
  if (!band || band.living || !band.guessedTo) return false;
  const last = Math.max(...(index.eventsOf.get(id) ?? []).map((event) => yearFrom(event.date) ?? -Infinity), ...(index.childrenOf.get(id) ?? []).map((link) => yearFrom(birthText(index, link.childId)) ?? -Infinity));
  return year > last;
}
export function ageIn(index: Index, id: string, year: number): string {
  const age = ageAt(birthText(index, id), `${year}`);
  return age ? formatAge(age) : '';
}

/** Ages along the line, stacked where the streams run close together. */
function YearMarks({ index, river, bands, year, X, y, width }: { index: Index; river: River; bands: Band[]; year: number; X: (x: number) => number; y: number; width: number }) {
  const marks = bands
    .flatMap((band) => {
      if (band.dry || band.from >= year + 1 || (!band.living && band.to < year)) return [];
      const at = bandAt(river, band, Math.min(band.to, Math.max(band.from, year)));
      const age = ageAt(birthText(index, band.id), `${year}`);
      if (!at || !age) return [];
      // The age someone reached that year. A range says it's worked out.
      const text = age.max - age.min > 1.01 ? `~${Math.round((age.min + age.max) / 2)}` : `${Math.floor(age.max)}`;
      return [{ id: band.id, x: X(at.mid), text }];
    })
    .sort((a, b) => a.x - b.x);
  const ends: number[] = [];
  // Zoomed far out, the ages would pile up. The panel beside the map has them all.
  const room = marks.length < 4 || (marks[marks.length - 1]!.x - marks[0]!.x) / marks.length >= 14;
  return (
    <g aria-hidden='true'>
      <path d={`M0 ${y}H${width}`} stroke={config.colors.line} strokeWidth='2' />
      {(room ? marks : []).map(({ id, x, text }) => {
        const half = text.length * 4 + 2;
        let row = ends.findIndex((end) => x - half > end);
        // Too many to read: the panel beside the map lists everyone.
        if (row < 0 && ends.length >= 3) return null;
        if (row < 0) row = ends.length;
        ends[row] = x + half;
        return (
          <text key={id} x={x} y={y - 8 - row * 15} textAnchor='middle' className='map-halo tabular-nums' fontSize='13' fontWeight='700' fontFamily={config.fonts.interface}>
            {text}
          </text>
        );
      })}
    </g>
  );
}

function YearHandle({ year, river, y, alive, width, scroller, yearAt, onYear }: { year: number; river: River; y: number; alive: number; width: number; scroller: React.RefObject<HTMLDivElement | null>; yearAt: (y: number) => number; onYear: (year: number, done: boolean) => void }) {
  const low = Math.ceil(river.minYear);
  const high = Math.floor(river.now);
  const clamp = (value: number) => Math.min(high, Math.max(low, Math.round(value)));
  const dragging = useRef<{ clientY: number; frame: number } | null>(null);
  const toYear = useRef(yearAt);
  toYear.current = yearAt;
  const step = () => {
    const box = scroller.current;
    const drag = dragging.current;
    if (!box || !drag) return;
    const rect = box.getBoundingClientRect();
    const at = drag.clientY - rect.top;
    const edge = 70;
    if (at < edge) box.scrollTop -= Math.min(16, (edge - at) / 5);
    else if (at > rect.height - edge) box.scrollTop += Math.min(16, (at - rect.height + edge) / 5);
    onYear(clamp(toYear.current(at + box.scrollTop)), false);
    drag.frame = requestAnimationFrame(step);
  };
  const end = () => {
    if (!dragging.current) return;
    cancelAnimationFrame(dragging.current.frame);
    dragging.current = null;
    onYear(year, true);
  };
  return (
    <div
      className='absolute left-0 z-10 h-8 -translate-y-1/2 cursor-ns-resize touch-none select-none'
      style={{ top: y, width: '100%' }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = { clientY: event.clientY, frame: requestAnimationFrame(step) };
      }}
      onPointerMove={(event) => {
        if (dragging.current) dragging.current.clientY = event.clientY;
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div className='sticky left-0 h-8' style={{ width }}>
        <div
          role='slider'
          tabIndex={0}
          aria-label='Year line'
          aria-orientation='vertical'
          aria-valuemin={low}
          aria-valuemax={high}
          aria-valuenow={year}
          aria-valuetext={`${year}, ${alive} ${alive === 1 ? 'person' : 'people'} alive`}
          className='flex h-8 w-[4.25rem] items-center justify-center bg-line font-heading text-xl text-white'
          onKeyDown={(event) => {
            const jump = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1, PageUp: -10, PageDown: 10 }[event.key];
            const next = event.key === 'Home' ? low : event.key === 'End' ? high : jump ? clamp(year + jump) : null;
            if (next === null) return;
            event.preventDefault();
            onYear(next, true);
          }}
        >
          {year}
        </div>
      </div>
    </div>
  );
}

function AddButtons({ band, river, X, Y, onAdd }: { band: Band; river: River; X: (x: number) => number; Y: (year: number) => number; onAdd: NonNullable<Props['onAdd']> }) {
  const top = bandAt(river, band, band.from + 0.6);
  const side = Math.min(band.to, band.from + Math.min(17, (band.to - band.from) * 0.4));
  const middle = bandAt(river, band, side);
  if (!top || !middle) return null;
  const style = 'absolute z-10 h-8 border border-border bg-background px-2.5 text-[0.8125rem] font-medium whitespace-nowrap hover:bg-accent';
  return (
    <div role='group' aria-label='Add a relative'>
      <button type='button' className={`${style} -translate-x-1/2 -translate-y-full`} style={{ left: X(top.mid), top: Y(band.from) - 8 }} onClick={() => onAdd('parent')}>
        + Parent
      </button>
      <button type='button' className={`${style} -translate-x-full`} style={{ left: X(middle.left) - 8, top: Y(side) - 16 }} onClick={() => onAdd('sibling')}>
        + Sibling
      </button>
      <button type='button' className={style} style={{ left: X(middle.right) + 8, top: Y(side) - 16 }} onClick={() => onAdd('partner')}>
        + Partner
      </button>
      <button type='button' className={style} style={{ left: X(middle.right) + 8, top: Y(side) + 22 }} onClick={() => onAdd('child')}>
        + Child
      </button>
    </div>
  );
}
