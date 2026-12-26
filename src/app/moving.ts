// Moves the water from its old course to its new one. While it moves, the river
// is painted on a canvas, names and all, and becomes SVG again when it settles.
// Rebuilding or fading that much SVG 60 times a second would drop frames.

import { startTransition, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { config } from '~/config';
import { blendRivers, linkShapes, type Shape } from '~/domain/draw';
import { bend, type River } from '~/domain/layout';
import { reducedMotion } from './motion';

const LENGTH = 1300;
const FADE = 320;

export type Place = { zoom: number; padTop: number; padLeft: (river: River) => number };
export type Name = { label: NonNullable<Shape['label']>; top: number; ink: string };
export type Fill = { of: (id: string, region: string) => { water: string; ink: string; bank: number } };
export type Painting = {
  canvas: RefObject<HTMLCanvasElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
  place: RefObject<Place>;
  fill: RefObject<Fill>;
  name: RefObject<(id: string) => Name | null>;
};

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * `look` is whatever decides the colors, such as who is lit. When it changes the
 * colors fade, and when the layout changes the water moves.
 */
export function useMovingRiver(target: River, look: unknown, painting: Painting): { river: River; painted: boolean } {
  const [shown, setShown] = useState(target);
  const [painted, setPainted] = useState(false);
  const from = useRef(target);
  const seen = useRef({ target, look, fill: null as Fill | null });
  const frame = useRef(0);

  useLayoutEffect(() => {
    const before = from.current;
    const last = seen.current;
    const fill = painting.fill.current;
    seen.current = { target, look, fill };
    if (last.target === target && last.look === look) return;
    cancelAnimationFrame(frame.current);
    const still = before === target;
    if (reducedMotion() || !last.fill || before.step !== target.step || !before.bands.length) {
      from.current = target;
      setPainted(false);
      setShown(target);
      return;
    }
    setPainted(true);
    const colors: Fill = { of: last.fill.of };
    let start = 0;
    const tick = (now: number) => {
      // The clock starts with the first frame, not with the work before it.
      start ||= now;
      const t = Math.min(1, (now - start) / (still ? FADE : LENGTH));
      const next = t >= 1 || still ? target : blendRivers(before, target, ease(t));
      from.current = next;
      const fade = Math.min(1, (now - start) / FADE);
      paint(next, painting, (id, region) => {
        const after = painting.fill.current.of(id, region);
        if (fade >= 1) return after;
        const old = colors.of(id, region);
        return { water: mix(old.water, after.water, fade), ink: mix(old.ink, after.ink, fade), bank: after.bank };
      });
      if (t < 1) frame.current = requestAnimationFrame(tick);
      else {
        // The painting goes away in the same step that puts the real river there.
        startTransition(() => {
          setShown(target);
          setPainted(false);
        });
      }
    };
    // The first picture is ready before the SVG steps aside.
    tick(performance.now());
    return () => cancelAnimationFrame(frame.current);
  }, [target, look, painting]);

  return { river: shown, painted };
}

const parts = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
function mix(a: string, b: string, t: number): string {
  if (a === b) return b;
  const to = parts(b);
  return `rgb(${parts(a).map((value, i) => Math.round(value + (to[i]! - value) * t)).join(' ')})`;
}

function paint(river: River, { canvas, scroller, place, name }: Painting, fill: Fill['of']) {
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
    let bank = 0.9;
    for (const run of runs) {
      if (run.to <= run.from) continue;
      const color = fill(band.id, run.region);
      ink = color.ink;
      bank = color.bank;
      pen.beginPath();
      for (let k = run.from; k <= run.to; k += 1) pen.lineTo(bend(band.x[k]! - band.w[k]! / 2, y0 + k * unit), y0 + k * unit);
      for (let k = run.to; k >= run.from; k -= 1) pen.lineTo(bend(band.x[k]! + band.w[k]! / 2, y0 + k * unit), y0 + k * unit);
      pen.fillStyle = color.water;
      pen.fill();
    }
    pen.strokeStyle = ink;
    pen.lineWidth = bank;
    pen.setLineDash(band.dry ? [5, 4] : []);
    for (const side of [-0.5, 0.5]) {
      pen.beginPath();
      for (let k = a; k <= b; k += 1) pen.lineTo(bend(band.x[k]! + side * band.w[k]!, y0 + k * unit), y0 + k * unit);
      pen.stroke();
    }
  }  pen.setLineDash([]);
  for (const link of linkShapes(river)) {
    const course = new Path2D(link.d);
    const color = fill(link.to, link.region);
    const lines: [string, number][] = link.reason === 'far-parents' ? [[config.colors.paper, 8], [color.ink, 6], [color.water, 4.4]] : [[config.colors.paper, 8], [color.ink, 1]];
    for (const [stroke, wide] of lines) {
      pen.strokeStyle = stroke;
      pen.lineWidth = wide;
      pen.stroke(course);
    }
  }
  for (const band of river.bands) {
    const y0 = band.first * unit;
    if (band.dry || y0 > low || y0 + band.x.length * unit < top) continue;
    if (Math.abs(band.x[0]! - (left + right) / 2) > (right - left) / 2 + 200) continue;
    const words = name.current(band.id);
    // A new stream gets its name once there's room for it.
    if (words && words.label.size * zoom >= 7.4 && words.top + words.label.drop + words.label.length < y0 + band.x.length * unit) letter(pen, words, (y) => {
      const at = Math.max(0, Math.min(band.x.length - 1.001, (y - y0) / unit));
      const k = Math.floor(at);
      const next = band.x[k + 1] ?? band.x[k]!;
      return bend(band.x[k]! + (next - band.x[k]!) * (at - k), y);
    }, y0 + band.x.length * unit);
  }
}

type Type = { image: HTMLCanvasElement; x: number; y: number; w: number; h: number; wide: number };
let tray: { scale: number; image: HTMLCanvasElement; pen: CanvasRenderingContext2D; x: number; y: number; row: number; letters: Map<string, Type> } | null = null;

/**
 * Letters cast once, like metal type, then set at any angle. A browser draws a
 * live letter again for every new angle, which is far too slow for moving water.
 */
function cast(sign: string, style: string, size: number, ink: string, scale: number): Type | null {
  if (!tray || tray.scale !== scale) {
    const image = document.createElement('canvas');
    image.width = image.height = 2048;
    const pen = image.getContext('2d');
    if (!pen) return null;
    tray = { scale, image, pen, x: 0, y: 0, row: 0, letters: new Map() };
  }
  const id = `${style}|${size.toFixed(1)}|${ink}|${sign}`;
  const ready = tray.letters.get(id);
  if (ready) return ready;
  const { pen } = tray;
  pen.setTransform(scale, 0, 0, scale, 0, 0);
  pen.font = `${style} ${size}px ${config.fonts.map}`;
  const wide = pen.measureText(sign).width;
  const w = Math.ceil((wide + size * 0.8) * scale);
  const h = Math.ceil(size * 1.6 * scale);
  if (tray.x + w > 2048) {
    tray.x = 0;
    tray.y += tray.row;
    tray.row = 0;
  }
  if (tray.y + h > 2048) {
    // Full: start a new tray. Letters already set keep their old one.
    tray = null;
    return cast(sign, style, size, ink, scale);
  }
  pen.setTransform(scale, 0, 0, scale, tray.x, tray.y);
  pen.fillStyle = ink;
  pen.textAlign = 'center';
  pen.fillText(sign, w / scale / 2, size * 1.1);
  const made = { image: tray.image, x: tray.x, y: tray.y, w, h, wide };
  tray.letters.set(id, made);
  tray.x += w;
  tray.row = Math.max(tray.row, h);
  return made;
}

/** Sets a name along the water, 1 letter at a time. */
function letter(pen: CanvasRenderingContext2D, { label, top, ink }: Name, x: (y: number) => number, end: number) {
  const base = pen.getTransform();
  let y = top + label.drop;
  let here = x(y);
  const forward = (length: number) => {
    // Along the curve, not straight down.
    for (let left = length; left > 0; ) {
      const slope = x(y + 1) - here;
      const part = Math.min(left, 3);
      y += part / Math.hypot(1, slope);
      here = x(y);
      left -= part;
    }
  };
  const set = (text: string, size: number, style: string) => {
    for (const sign of text) {
      const type = cast(sign, style, size, ink, base.a);
      if (!type) return;
      forward(type.wide / 2);
      if (y > end) return;
      if (sign !== ' ') {
        const slope = x(y + 0.5) - x(y - 0.5);
        const long = Math.hypot(1, slope);
        // The matrix that turns the letter to run down the stream.
        pen.setTransform(slope / long, 1 / long, -1 / long, slope / long, base.a * here + base.e, base.d * y + base.f);
        pen.drawImage(type.image, type.x, type.y, type.w, type.h, -type.w / 2, (label.size * 0.32 - size * 1.1) * base.a, type.w, type.h);
      }
      forward(type.wide / 2);
    }
  };
  forward(8);
  set(label.text, label.size, 'italic');
  if (label.dates) {
    forward(label.size * 0.6);
    set(label.dates, label.size * 0.8, 'normal');
  }
  pen.setTransform(base);
}
