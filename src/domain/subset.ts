import { indexFamily, storyPeople } from './family';
import type { Family } from './types';

/** The part of a family that holds only these people. */
export function subsetFamily(family: Family, ids: Set<string>): Family {
  const event = family.event.filter((row) => ids.has(row.personId));
  const union = family.union
    .filter((row) => ids.has(row.a) || ids.has(row.b))
    .map((row) => ({ ...row, a: ids.has(row.a) ? row.a : '', b: ids.has(row.b) ? row.b : '' }))
    .filter((row) => row.a && row.b);
  const mark = family.mark.filter((row) => ids.has(row.personId));
  const photos = new Set(mark.map((row) => row.photoId));
  return {
    ...family,
    person: family.person.filter((row) => ids.has(row.id)),
    event,
    union,
    parent: family.parent.filter((row) => ids.has(row.childId) && ids.has(row.parentId)),
    story: family.story.filter((row) => storyPeople(row).every((id) => ids.has(id))),
    mark,
    photo: family.photo.filter((row) => photos.has(row.id))
  };
}

/** Adds the partners of everyone in a set, so couples stay together on paper. */
export function withPartners(family: Family, ids: Set<string>): Set<string> {
  const index = indexFamily(family);
  const all = new Set(ids);
  for (const id of ids) for (const union of index.unionsOf.get(id) ?? []) for (const other of [union.a, union.b]) if (index.people.has(other)) all.add(other);
  return all;
}

export type Sheet = { column: number; row: number; name: string; x: number; y: number; width: number; height: number };

/**
 * Cuts a poster into sheets that overlap a little, so they can be taped
 * together. Sizes are in inches; x, y, width, and height are poster units.
 */
export function cutSheets(poster: { width: number; height: number }, paper: { width: number; height: number }, across: number, margin = 0.4, overlap = 0.4): { sheets: Sheet[]; columns: number; rows: number; scale: number } {
  const inside = { width: paper.width - margin * 2, height: paper.height - margin * 2 };
  const fullWidth = across * inside.width - (across - 1) * overlap;
  const scale = fullWidth / poster.width;
  const stepY = inside.height - overlap;
  const rows = Math.max(1, Math.ceil((poster.height * scale - overlap) / stepY - 1e-6));
  const sheets: Sheet[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < across; column += 1) {
      sheets.push({ column, row, name: `${letters(row)}${column + 1}`, x: (column * (inside.width - overlap)) / scale, y: (row * stepY) / scale, width: inside.width / scale, height: inside.height / scale });
    }
  }
  return { sheets, columns: across, rows, scale };
}
function letters(n: number): string {
  return n < 26 ? String.fromCharCode(65 + n) : letters(Math.floor(n / 26) - 1) + String.fromCharCode(65 + (n % 26));
}
