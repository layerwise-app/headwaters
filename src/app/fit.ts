// How the sheet fits its window: the blank room above the river for the
// title, and the zoom that shows every year at once.

import { bend, yOf, type River } from '~/domain/layout';

/** Room for the years on the left, and a margin on the right. */
export const AXIS = 62;
export const SIDE = 40;
/** Blank paper above the first birth when the whole river is shown. */
const LEAST = 28;
/** Blank paper under today. */
export const FOOT = 24;

export type Title = { width: number; height: number; top: number };

/** Space left of the river, which sits in the middle of a wide sheet. */
export function besides(river: River, zoom: number, width: number): number {
  const wide = (river.right - river.left) * zoom;
  const full = Math.max(width, wide + AXIS + SIDE);
  return Math.max(AXIS, (full - wide) / 2 + (full > wide + AXIS + SIDE ? AXIS / 4 : 0));
}

/** Space above the river. The title sits in the blank corner of the sheet, and
 * the river starts below it only where the 2 would touch, or all of it does
 * when it is wider than the window and can be moved "under" the title. */
export function above(river: River, zoom: number, padLeft: number, title: Title, under: boolean, whole = false): number {
  if (!river.bands.length) return title.top + title.height + 20;
  const edge = under ? Infinity : river.left + (title.width + AXIS + 24 - padLeft) / zoom;
  let first = Infinity;
  let source = Infinity;
  for (const band of river.bands) {
    band.x.forEach((x, k) => {
      const y = (band.first + k) * river.step * river.yearHeight;
      source = Math.min(source, y);
      if (y < first && bend(x - band.w[k]! / 2, y) < edge) first = y;
    });
  }
  const least = whole ? LEAST - source * zoom : 40;
  return Number.isFinite(first) ? Math.max(least, title.top + title.height + 20 - first * zoom) : least;
}

/** Width of the full title with its intro. Narrow windows make it narrower. */
const INTRO = 400;

/** The full intro belongs to the first view. Smaller than that, or where a
 * panel takes its room, the name alone stands in the corner. */
export function introFits(at: { zoom: number; first: number; width: number; small: boolean; below: boolean }): boolean {
  if (at.below || at.zoom < at.first * 0.985) return false;
  return at.small || AXIS + 6 + INTRO + 8 <= at.width;
}

export type Place = { left: number; top: number; width: number; height: number };

/** False when an edge, a panel, or the year line would cut through the title.
 * "width" and "height" of the view are what no panel covers. */
export function introShows(title: Place, view: Place, line: number | null): boolean {
  if (title.left < view.left || title.left + title.width > view.left + view.width) return false;
  if (title.top < view.top || title.top + title.height > view.top + view.height) return false;
  return line === null || line < title.top - 16 || line > title.top + title.height + 16;
}

export function acrossZoom(river: River, width: number): number {
  return Math.min(1.25, (width - AXIS - SIDE) / Math.max(320, river.right - river.left));
}

/** The largest zoom that shows the first birth and today together. */
export function wholeZoom(river: River, view: { width: number; height: number }, title: Title, small: boolean): number {
  const years = yOf(river, river.maxYear);
  const fits = (zoom: number) => above(river, zoom, besides(river, zoom, view.width), title, small, true) + years * zoom + FOOT <= view.height;
  let high = acrossZoom(river, view.width);
  if (high > 0 && fits(high)) return high;
  let low = 0.02;
  high = Math.max(low, high);
  for (let n = 0; n < 16; n += 1) {
    const middle = (low + high) / 2;
    if (fits(middle)) low = middle;
    else high = middle;
  }
  return low;
}
