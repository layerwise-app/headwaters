// The 1 photo that stands for a person, and the part of it around their face.

import { parseDate, yearOf } from './dates';
import type { Index } from './family';
import type { Mark, Photo } from './types';

/** Width divided by height. */
export const PORTRAIT_SHAPE = 4 / 5;

/** Fewest other faces first, then the newest, so relatives today know them. */
export function portraitOf(index: Index, id: string): { photo: Photo; mark: Mark } | null {
  let best: { photo: Photo; mark: Mark; faces: number; day: number } | null = null;
  for (const mark of index.marksOf.get(id) ?? []) {
    const photo = index.photos.get(mark.photoId);
    if (!photo || photo.file.startsWith('missing:')) continue;
    const faces = index.marksIn.get(photo.id)?.length ?? 1;
    const read = parseDate(photo.date);
    const day = read ? (Number.isFinite(read.latest) ? read.latest : read.earliest) : -Infinity;
    if (!best || faces < best.faces || (faces === best.faces && day > best.day)) best = { photo, mark, faces, day };
  }
  return best && { photo: best.photo, mark: best.mark };
}

export type Crop = { left: number; top: number; width: number; height: number };

/** A cut around the face, in parts of the photo from 0 to 1. A mark says where
 * a face is and not how big it is, so the room above it and the faces beside
 * it set the size. */
export function faceCrop(photo: Photo, mark: Mark, others: Mark[]): Crop {
  const wide = photo.width || 4;
  const high = photo.height || 5;
  const least = 0.3 * Math.min(wide, high);
  let height = Math.min(high, Math.max(0.4 * high, (mark.y * high) / 0.42));
  for (const other of others) {
    if (other.id === mark.id) continue;
    const apart = Math.max((Math.abs(other.x - mark.x) * wide) / PORTRAIT_SHAPE, Math.abs(other.y - mark.y) * high);
    height = Math.min(height, Math.max(least, apart * 1.2));
  }
  height = Math.min(height, wide / PORTRAIT_SHAPE);
  const width = height * PORTRAIT_SHAPE;
  const within = (value: number, most: number) => Math.min(Math.max(0, value), Math.max(0, most));
  return {
    left: within(mark.x * wide - width / 2, wide - width) / wide,
    top: within(mark.y * high - height * 0.42, high - height) / high,
    width: width / wide,
    height: height / high
  };
}

/** "summer 2025" as "2025" and "about 1908" as it is: the year, and any doubt. */
export function yearText(raw: string): string {
  const date = parseDate(raw);
  if (!date) return raw.trim();
  if (date.kind !== 'exact') return date.text.replace(/\b(?:[A-Z][a-z]+(?: \d{1,2},)?|spring|summer|fall|winter) (?=\d{4}\b)/g, '');
  const from = yearOf(date.earliest);
  return yearOf(date.latest) - from > 1 ? date.text : String(from);
}
