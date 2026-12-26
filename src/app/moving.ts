// Moves the water from its old course to its new one. A small river moves as
// SVG, names and all. A big one is painted on a canvas while it moves, and
// becomes SVG again when it settles, so it never drops to a slideshow.

import { startTransition, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { config } from '~/config';
import { blendRivers } from '~/domain/draw';
import { bend, type River } from '~/domain/layout';
import { reducedMotion } from './motion';

const LENGTH = 1300;
/** More streams than this in view are painted instead of rebuilt. */
const MANY = 130;

export type Place = { zoom: number; padTop: number; padLeft: (river: River) => number };
export type Painting = {
  canvas: RefObject<HTMLCanvasElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
  place: RefObject<Place>;
  fill: RefObject<(id: string, region: string) => { water: string; ink: string }>;
  /** How many streams are drawn right now. */
  drawn: RefObject<number>;
};

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function useMovingRiver(target: River, painting: Painting): { river: River; painted: boolean } {
  const [shown, setShown] = useState(target);
  const [painted, setPainted] = useState(false);
  const from = useRef(target);
  const frame = useRef(0);

  useLayoutEffect(() => {
    if (from.current === target) return;
    const before = from.current;
    cancelAnimationFrame(frame.current);
    if (reducedMotion() || before.step !== target.step || !before.bands.length) {
      from.current = target;
      setPainted(false);
      setShown(target);
      return;
    }
    const big = painting.drawn.current > MANY;
    if (big) setPainted(true);
    let start = 0;
    const tick = (now: number) => {
      // The clock starts with the first frame, not with the work before it.
      start ||= now;
      const t = Math.min(1, (now - start) / LENGTH);
      const next = t >= 1 ? target : blendRivers(before, target, ease(t));
      from.current = next;
      if (big) paint(next, painting);
      else setShown(next);
      if (t < 1) frame.current = requestAnimationFrame(tick);
      else if (big) startTransition(() => setShown(target));
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [target, painting]);

  // The painting goes away once the real river is underneath it.
  useEffect(() => {
    if (shown !== target || !painted) return;
    const id = requestAnimationFrame(() => setPainted(false));
    return () => cancelAnimationFrame(id);
  }, [shown, target, painted]);
  return { river: shown, painted };
}

function paint(river: River, { canvas, scroller, place, fill }: Painting) {
  const box = scroller.current;
  const sheet = canvas.current;
  const pen = sheet?.getContext('2d');
  if (!box || !sheet || !pen) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const width = box.clientWidth;
  const height = box.clientHeight;
  if (sheet.width !== Math.round(width * ratio) || sheet.height !== Math.round(height * ratio)) {
    sheet.width = Math.round(width * ratio);
    sheet.height = Math.round(height * ratio);
  }
  const { zoom, padTop, padLeft } = place.current;
  const dx = padLeft(river) - river.left * zoom - box.scrollLeft;
  const dy = padTop - box.scrollTop;
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.clearRect(0, 0, sheet.width, sheet.height);
  pen.setTransform(ratio * zoom, 0, 0, ratio * zoom, ratio * dx, ratio * dy);
  pen.lineWidth = 0.9;
  const unit = river.step * river.yearHeight;
  const top = -dy / zoom - 60;
  const low = (height - dy) / zoom + 60;
  const left = -dx / zoom - 60;
  const right = (width - dx) / zoom + 60;
  for (const band of river.bands) {
    const count = band.x.length;
    const y0 = band.first * unit;
    if (y0 > low || y0 + count * unit < top || count < 2) continue;
    const a = Math.max(0, Math.floor((top - y0) / unit));
    const b = Math.min(count - 1, Math.ceil((low - y0) / unit));
    if (b <= a) continue;
    const middle = band.x[(a + b) >> 1]!;
    if (Math.max(middle, band.x[a]!, band.x[b]!) < left || Math.min(middle, band.x[a]!, band.x[b]!) > right) continue;
    const cuts = band.regions.map((item) => Math.round((item.year - river.minYear) / river.step) - band.first);
    const runs = band.dry ? [{ from: a, to: b, region: '' }] : band.regions.map((item, n) => ({ from: Math.max(a, n ? cuts[n]! : 0), to: Math.min(b, cuts[n + 1] ?? count - 1), region: item.region }));
    let ink: string = config.colors.ink;
    for (const run of runs) {
      if (run.to <= run.from) continue;
      const color = fill.current(band.id, run.region);
      ink = color.ink;
      pen.beginPath();
      for (let k = run.from; k <= run.to; k += 1) pen.lineTo(bend(band.x[k]! - band.w[k]! / 2, y0 + k * unit), y0 + k * unit);
      for (let k = run.to; k >= run.from; k -= 1) pen.lineTo(bend(band.x[k]! + band.w[k]! / 2, y0 + k * unit), y0 + k * unit);
      pen.fillStyle = color.water;
      pen.fill();
    }
    pen.strokeStyle = ink;
    pen.setLineDash(band.dry ? [5, 4] : []);
    for (const side of [-0.5, 0.5]) {
      pen.beginPath();
      for (let k = a; k <= b; k += 1) pen.lineTo(bend(band.x[k]! + side * band.w[k]!, y0 + k * unit), y0 + k * unit);
      pen.stroke();
    }
  }
}
