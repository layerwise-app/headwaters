// Turns a laid-out river into shapes. The screen, the poster, and the share
// image all draw from here, so they always match.

import { fullName, lifespan, type Index } from './family';
import { bandAt, bend, yOf, type Band, type Link, type River } from './layout';

export type Shape = {
  id: string;
  dry: boolean;
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Flat color by region, from the top down. */
  parts: { region: string; d: string }[];
  /** The whole outline, for pointing at and for focus. */
  outline: string;
  banks: string;
  /** Lines across the stream: a move to a new region. */
  changes: string;
  cap: string;
  capUnsure: boolean;
  end: string;
  endUnsure: boolean;
  /** Fine lines that follow the bank, as an engraver would cut them. */
  flow: string;
  /** Two bars across the stream: this child came by adoption. */
  lock: string;
  label: { d: string; text: string; dates: string; size: number; length: number; /** Where it starts, below the spring. */ drop: number } | null;
};

type Point = [number, number];
const f = (value: number) => (Math.round(value * 10) / 10).toString();

/** A calm curve through the points. */
export function curve(points: Point[], move = 'M'): string {
  if (!points.length) return '';
  let d = `${move}${f(points[0]![0])} ${f(points[0]![1])}`;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[Math.max(0, i - 1)]!;
    const b = points[i]!;
    const c = points[i + 1]!;
    const e = points[Math.min(points.length - 1, i + 2)]!;
    d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`;
  }
  return d;
}

/** Average letter width of the map serif, in ems. */
const LETTER = 0.47;
export function textLength(text: string, size: number): number {
  return text.length * LETTER * size;
}

function bankPoints(river: River, band: Band, side: -1 | 0 | 1, inset = 0): Point[] {
  return band.x.map((x, k) => {
    const y = (band.first + k) * river.step * river.yearHeight;
    const half = Math.max(0, band.w[k]! / 2 - inset);
    return [bend(x + side * half, y), y];
  });
}

export function shapeOf(river: River, band: Band, index: Index, crossings: number[] = []): Shape {
  const unit = river.step * river.yearHeight;
  const left = bankPoints(river, band, -1);
  const right = bankPoints(river, band, 1);
  // Start and end on the true dates, not on the nearest step.
  const topY = Math.max(left[0]![1], Math.min(left[0]![1] + unit * 0.5, yOf(river, band.from)));
  const last = left.length - 1;
  const endY = band.dry ? left[last]![1] : Math.min(left[last]![1], Math.max(left[Math.max(0, last - 1)]![1] + 1, yOf(river, band.to)));
  const trim = (points: Point[]) => {
    const at = (y: number, a: Point, b: Point): Point => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1] || 1), y];
    const copy = [...points];
    if (last > 0) {
      const head = at(topY, points[0]!, points[1]!);
      const tail = at(endY, points[last - 1]!, points[last]!);
      copy[0] = head;
      copy[last] = tail;
    }
    return copy;
  };
  const L = trim(left);
  const R = trim(right);
  const across = (k: number) => `M${f(L[k]![0])} ${f(L[k]![1])}L${f(R[k]![0])} ${f(R[k]![1])}`;
  const closed = (from: number, to: number) => {
    const back = R.slice(from, to + 1).reverse();
    return `${curve(L.slice(from, to + 1))}L${f(back[0]![0])} ${f(back[0]![1])}${curve(back, 'L').replace(/^L[^C]*/, '')}Z`;
  };

  const parts: Shape['parts'] = [];
  let changes = '';
  if (!band.dry) {
    const cuts = band.regions.map((item) => Math.max(0, Math.min(last, Math.round((item.year - river.minYear) / river.step) - band.first)));
    cuts[0] = 0;
    band.regions.forEach((item, n) => {
      const from = cuts[n]!;
      const to = n + 1 < cuts.length ? cuts[n + 1]! : last;
      if (to <= from) return;
      parts.push({ region: item.region, d: closed(from, to) });
      if (n > 0) changes += across(from);
    });
    if (!parts.length) parts.push({ region: band.regions[0]?.region ?? '', d: closed(0, last) });
  }

  // The name sits in the water, a little below the spring.
  const person = index.people.get(band.id);
  let label: Shape['label'] = null;
  let labelTo = -1;
  let labelFrom = -1;
  if (person) {
    const width = Math.min(...band.w.slice(0, Math.min(8, band.w.length)));
    const size = Math.min(17, Math.max(10.5, width * 0.5 + 3));
    const middle = trim(bankPoints(river, band, 0));
    const full = fullName(person);
    const short = person.given.split(' ')[0] || full;
    const dates = lifespan(index, band.id);
    const small = size * 0.8;
    const fit = (from: number) => {
      const room = endY - from - 8;
      const text = textLength(full, size) < room ? full : textLength(short, size) < room ? short : '';
      const length = textLength(text, size);
      const withDates = Boolean(text && dates) && length + textLength(dates, small) + size * 1.4 < room;
      return { from, text, withDates, total: length + (withDates ? textLength(dates, small) + size * 1.4 : 0) };
    };
    // Where a stream leaves its parents sideways, the name waits for calm water.
    let calm = 0;
    for (let k = 0; k < Math.min(last, 8); k += 1) if (Math.abs(middle[k + 1]![0] - middle[k]![0]) > (middle[k + 1]![1] - middle[k]![1]) * 1.15) calm = k + 1;
    const plain = fit(topY);
    let best = calm ? fit(middle[calm]![1]) : plain;
    // It also steps below a channel that crosses here.
    for (const y of [...crossings].sort((a, b) => a - b)) if (y > best.from - 6 && y < best.from + best.total + 14) best = fit(y + 5);
    if (best.text.length < plain.text.length) best = plain;
    if (best.text) {
      const next = middle.findIndex((point) => point[1] > best.from + 0.5);
      const a = middle[Math.max(0, next - 1)]!;
      const b = middle[next]!;
      const head: Point = [a[0] + ((b[0] - a[0]) * (best.from - a[1])) / (b[1] - a[1] || 1), best.from];
      labelFrom = next - 1;
      labelTo = Math.min(last, next + Math.ceil((best.total + 16) / unit) + 1);
      label = { d: curve([head, ...middle.slice(next, labelTo + 3)]), text: best.text, dates: best.withDates ? dates : '', size, length: best.total, drop: best.from - topY };
    }
  }

  let flow = '';
  if (!band.dry) {
    const most = Math.max(...band.w);
    for (let line = 1; line * 7.5 < most - 9 && most > 25; line += 1) {
      let run: Point[] = [];
      const flush = () => {
        if (run.length > 3) flow += curve(run);
        run = [];
      };
      band.x.forEach((x, k) => {
        const offset = line * 7.5;
        const inName = k >= labelFrom && k <= labelTo;
        if (k === 0 || k >= last || band.w[k]! < 23 || offset > band.w[k]! - 6 || inName) return flush();
        const y = (band.first + k) * unit;
        run.push([bend(x - band.w[k]! / 2 + offset, y), y]);
      });
      flush();
    }
  }

  let lock = '';
  if (river.entries.get(band.id)?.kind === 'adoptive' && last > 1) {
    for (const y of [topY + 3, topY + 7]) {
      const at = bandAt(river, band, river.minYear + y / river.yearHeight);
      if (at) lock += `M${f(at.left - 3)} ${f(y)}L${f(at.right + 3)} ${f(y)}`;
    }
  }
  const xs = [...L, ...R].map((point) => point[0]);
  return {
    id: band.id,
    dry: band.dry,
    top: topY,
    bottom: endY,
    left: Math.min(...xs),
    right: Math.max(...xs),
    parts,
    outline: closed(0, last),
    banks: curve(L) + curve(R),
    changes,
    cap: across(0),
    capUnsure: band.guessedFrom || band.cut,
    end: band.living ? '' : across(last),
    endUnsure: band.guessedTo,
    flow,
    lock,
    label
  };
}

export type LinkShape = Link & { d: string; region: string; x: number; y: number };

export function linkShapes(river: River): LinkShape[] {
  const shapes: LinkShape[] = [];
  for (const link of river.links) {
    const from = river.byId.get(link.from);
    const to = river.byId.get(link.to);
    if (!from || !to) continue;
    const startYear = Math.min(from.to, Math.max(from.from, link.fromYear));
    const endYear = Math.min(to.to, Math.max(to.from, link.toYear));
    const a = bandAt(river, from, startYear);
    const b = bandAt(river, to, endYear);
    if (!a || !b) continue;
    const toRight = b.mid > a.mid;
    const x1 = toRight ? a.right : a.left;
    const y1 = yOf(river, startYear);
    const top = link.kind === 'parent' && link.reason === 'far-parents';
    const x2 = top ? b.mid : toRight ? b.left : b.right;
    const y2 = yOf(river, endYear);
    const reach = Math.min(90, Math.abs(x2 - x1) * 0.45);
    const dir = toRight ? 1 : -1;
    const d = top
      ? `M${f(x1)} ${f(y1)}C${f(x1 + dir * reach)} ${f(y1 - 4)} ${f(x2)} ${f(y2 - 34)} ${f(x2)} ${f(y2)}`
      : `M${f(x1)} ${f(y1)}C${f(x1 + dir * reach)} ${f(y1 + 14)} ${f(x2 - dir * reach)} ${f(y2 - 14)} ${f(x2)} ${f(y2)}`;
    shapes.push({ ...link, d, region: to.regions[0]?.region ?? '', x: (x1 + x2) / 2, y: (y1 + y2) / 2 });
  }
  return shapes;
}

/** Heights where a channel to someone else crosses a stream, so names can step aside. */
export function crossingsOf(river: River, links: LinkShape[]): Map<string, number[]> {
  const found = new Map<string, number[]>();
  for (const link of links) {
    const p = (link.d.match(/-?[\d.]+/g) ?? []).map(Number);
    if (p.length !== 8) continue;
    const near = river.bands.filter((band) => band.id !== link.from && band.id !== link.to && yOf(river, band.from) < Math.max(p[1]!, p[7]!) && yOf(river, band.to) > Math.min(p[1]!, p[7]!));
    for (let i = 0; i <= 60; i += 1) {
      const t = i / 60;
      const at = (n: number) => (1 - t) ** 3 * p[n]! + 3 * (1 - t) ** 2 * t * p[n + 2]! + 3 * (1 - t) * t * t * p[n + 4]! + t ** 3 * p[n + 6]!;
      const [x, y] = [at(0), at(1)];
      for (const band of near) {
        const here = bandAt(river, band, river.minYear + y / river.yearHeight);
        if (!here || x < here.left || x > here.right) continue;
        const list = found.get(band.id);
        if (list) list.push(y);
        else found.set(band.id, [y]);
      }
    }
  }
  return found;
}

export type RegionKey = { region: string; fill: number; count: number };

/**
 * Gives the 5 map colors to the 5 biggest regions, in the order the family
 * reached them. Other places are hatched, and unknown places stay paper white.
 */
export function regionKeys(river: River): RegionKey[] {
  const counts = new Map<string, { count: number; first: number }>();
  for (const band of river.bands) {
    for (const { region, year } of band.regions) {
      if (!region) continue;
      const item = counts.get(region) ?? { count: 0, first: Infinity };
      item.count += 1;
      item.first = Math.min(item.first, year);
      counts.set(region, item);
    }
  }
  const biggest = [...counts].sort((a, b) => b[1].count - a[1].count || (a[0] < b[0] ? -1 : 1)).slice(0, 5);
  return biggest
    .sort((a, b) => a[1].first - b[1].first || (a[0] < b[0] ? -1 : 1))
    .map(([region, item], fill) => ({ region, fill, count: item.count }));
}

/** A river part way between 2 layouts, for moving water. */
export function blendRivers(before: River, after: River, t: number): River {
  if (before.step !== after.step) return after;
  const shift = Math.round((before.minYear - after.minYear) / after.step);
  const rank = new Map(after.order.map((id, i) => [id, i]));
  /** The closest stream that was already there, to ride beside. */
  const beside = (band: Band) => {
    const at = rank.get(band.id) ?? 0;
    for (let step = 1; step < after.order.length; step += 1) {
      for (const i of [at - step, at + step]) {
        const other = after.byId.get(after.order[i]!);
        if (other && before.byId.has(other.id) && other.first <= band.first && other.first + other.x.length > band.first) return other;
      }
    }
    return null;
  };
  const bands = after.bands.map((band) => {
    const old = before.byId.get(band.id);
    if (!old) {
      // New water runs down from its spring.
      const count = Math.max(2, Math.ceil(band.x.length * t));
      const guide = beside(band);
      const was = guide && before.byId.get(guide.id)!;
      const drift = (k: number) => {
        if (!guide || !was) return 0;
        const row = Math.min(guide.x.length - 1, k + band.first - guide.first);
        const then = Math.max(0, Math.min(was.x.length - 1, row + guide.first - was.first - shift));
        return (was.x[then]! - guide.x[row]!) * (1 - t);
      };
      return { ...band, x: band.x.slice(0, count).map((x, k) => x + drift(k)), w: band.w.slice(0, count).map((w) => w * Math.min(1, 0.3 + t)) };
    }
    const at = (list: number[], k: number) => list[Math.max(0, Math.min(list.length - 1, k + band.first - old.first - shift))]!;
    return { ...band, x: band.x.map((x, k) => at(old.x, k) * (1 - t) + x * t), w: band.w.map((w, k) => at(old.w, k) * (1 - t) + w * t) };
  });
  return { ...after, bands, byId: new Map(bands.map((band) => [band.id, band])), left: before.left * (1 - t) + after.left * t, right: before.right * (1 - t) + after.right * t };
}

/** A single line that swims the way between 2 people, up one stream and down the next. */
export function traceLine(river: River, path: string[], steps: { go: 'up' | 'down' | 'partner' }[]): string {
  const points: Point[] = [];
  const mid = (id: string, year: number): Point | null => {
    const band = river.byId.get(id);
    const at = band && bandAt(river, band, Math.min(band.to, Math.max(band.from, year)));
    return at ? [at.mid, yOf(river, Math.min(band!.to, Math.max(band!.from, year)))] : null;
  };
  const add = (id: string, year: number) => {
    const point = mid(id, year);
    if (!point) return;
    const last = points[points.length - 1];
    if (last && Math.hypot(last[0] - point[0], last[1] - point[1]) < 3) return;
    points.push(point);
  };
  /** Follows a stream between 2 years, so the line stays in the water. */
  const swim = (id: string, from: number, to: number) => {
    const count = Math.max(1, Math.round(Math.abs(to - from) / 4));
    for (let i = 0; i <= count; i += 1) add(id, from + ((to - from) * i) / count);
  };
  const first = river.byId.get(path[0]!);
  if (!first) return '';
  const meet = (a: string, b: string) => {
    const join = river.joins.find((item) => (item.a === a && item.b === b) || (item.a === b && item.b === a));
    const one = river.byId.get(a);
    const two = river.byId.get(b);
    if (join) return join.year;
    return one && two ? Math.max(one.from, two.from) + 20 : 0;
  };
  let at = Math.min(first.to, first.from + Math.min(18, (first.to - first.from) * 0.5));
  steps.forEach((step, i) => {
    const from = path[i]!;
    const to = path[i + 1]!;
    const next = step.go === 'down' ? river.byId.get(to)?.from : step.go === 'up' ? river.byId.get(from)?.from : meet(from, to);
    const year = next ?? at;
    const leave = step.go === 'down' ? year - 1.5 : year + (step.go === 'up' ? 1 : 0);
    swim(from, at, leave);
    at = step.go === 'up' ? year - 1.5 : step.go === 'down' ? year + 1 : year;
    add(to, at);
  });
  const end = river.byId.get(path[path.length - 1]!)!;
  if (end) swim(end.id, at, Math.min(end.to, Math.max(at, end.from + Math.min(18, (end.to - end.from) * 0.5))));
  return curve(points);
}
