import type { Change, Family, Fields, Op, TableName, Tables } from './types';
import { TABLES } from './types';

type Row = Fields & { id: string };

function rowsOf(family: Family, table: TableName): Row[] {
  return family[table] as unknown as Row[];
}

/** A copy of the family with the steps applied. The original stays as it was. */
export function applyOps(family: Family, ops: Op[]): Family {
  const next = { ...family };
  const touched = new Map<TableName, Map<string, Row>>();
  for (const op of ops) {
    let rows = touched.get(op.table);
    if (!rows) {
      rows = new Map(rowsOf(family, op.table).map((row) => [row.id, row]));
      touched.set(op.table, rows);
    }
    const row = rows.get(op.id);
    if (op.set === null) rows.delete(op.id);
    else if (op.was === null) rows.set(op.id, { ...op.set, id: op.id });
    else if (row) rows.set(op.id, { ...row, ...op.set, id: op.id });
  }
  for (const [table, rows] of touched) {
    (next as Record<TableName, unknown>)[table] = [...rows.values()];
  }
  return next;
}

export function addOp<K extends TableName>(table: K, row: Tables[K]): Op {
  const { id, ...fields } = row as unknown as Row;
  return { table, id, set: fields, was: null };
}

/** Only the fields that differ, or null when nothing does. */
export function editOp<K extends TableName>(table: K, row: Tables[K], values: Partial<Tables[K]>): Op | null {
  const set: Fields = {};
  const was: Fields = {};
  for (const [key, value] of Object.entries(values)) {
    const before = (row as unknown as Row)[key];
    if (key === 'id' || before === value || value === undefined) continue;
    set[key] = value as Fields[string];
    was[key] = before!;
  }
  return Object.keys(set).length ? { table, id: row.id, set, was } : null;
}

export function removeOp<K extends TableName>(table: K, row: Tables[K]): Op {
  const { id, ...fields } = row as unknown as Row;
  return { table, id, set: null, was: fields };
}

export type Clash = {
  op: Op;
  field: string;
  /** What this change expected to find. */
  expected: string;
  /** What is there now. */
  current: string;
  reason: 'changed' | 'gone' | 'exists' | 'in-use';
};

/**
 * Splits steps into ones that still fit and ones that would write over
 * someone else's work. Two people editing different fields never clash.
 */
export function checkOps(family: Family, ops: Op[]): { fits: Op[]; clashes: Clash[] } {
  const fits: Op[] = [];
  const clashes: Clash[] = [];
  const maps = new Map(TABLES.map((table) => [table, new Map(rowsOf(family, table).map((row) => [row.id, row]))]));
  for (const op of ops) {
    const row = maps.get(op.table)!.get(op.id);
    if (op.was === null) {
      if (row) clashes.push({ op, field: '', expected: '', current: '', reason: 'exists' });
      else {
        fits.push(op);
        maps.get(op.table)!.set(op.id, { ...op.set!, id: op.id });
      }
      continue;
    }
    if (!row) {
      if (op.set !== null) clashes.push({ op, field: '', expected: '', current: '', reason: 'gone' });
      continue;
    }
    const expected = op.was;
    const keys = Object.keys(op.set ?? op.was);
    const different = keys.filter((key) => row[key] !== expected[key]);
    if (op.set === null) {
      if (different.length) {
        const field = different[0]!;
        clashes.push({ op, field, expected: String(expected[field] ?? ''), current: String(row[field] ?? ''), reason: 'changed' });
      } else {
        fits.push(op);
        maps.get(op.table)!.delete(op.id);
      }
      continue;
    }
    // Someone already wrote the same value: nothing to do for that field.
    const clashing = different.filter((key) => row[key] !== op.set![key]);
    for (const field of clashing) {
      clashes.push({
        op: { ...op, set: { [field]: op.set[field]! }, was: { [field]: expected[field]! } },
        field,
        expected: String(expected[field] ?? ''),
        current: String(row[field] ?? ''),
        reason: 'changed'
      });
    }
    const keep = keys.filter((key) => !different.includes(key));
    if (keep.length) {
      const next = {
        ...op,
        set: Object.fromEntries(keep.map((key) => [key, op.set![key]!])),
        was: Object.fromEntries(keep.map((key) => [key, expected[key]!]))
      };
      fits.push(next);
      maps.get(op.table)!.set(op.id, { ...row, ...next.set });
    }
  }
  return { fits, clashes };
}

/** The steps that put a change back, last step first. */
export function reverseOps(ops: Op[]): Op[] {
  return ops.map((op) => ({ table: op.table, id: op.id, set: op.was, was: op.set })).reverse();
}

const REFERENCES: Record<TableName, [TableName, string][]> = {
  person: [
    ['union', 'a'],
    ['union', 'b'],
    ['parent', 'childId'],
    ['parent', 'parentId'],
    ['event', 'personId'],
    ['story', 'people'],
    ['mark', 'personId']
  ],
  place: [
    ['union', 'placeId'],
    ['event', 'placeId'],
    ['photo', 'placeId']
  ],
  source: [
    ['union', 'sourceId'],
    ['parent', 'sourceId'],
    ['event', 'sourceId'],
    ['story', 'sourceId']
  ],
  photo: [['mark', 'photoId']],
  union: [],
  parent: [],
  event: [],
  story: [],
  mark: []
};

/** Rows that still point at this one. */
export function referencesTo(family: Family, table: TableName, id: string): { table: TableName; id: string; field: string }[] {
  const found: { table: TableName; id: string; field: string }[] = [];
  for (const [from, field] of REFERENCES[table]) {
    for (const row of rowsOf(family, from)) {
      const value = String(row[field] ?? '');
      if (value === id || (from === 'story' && value.split(/\s+/).includes(id))) found.push({ table: from, id: row.id, field });
    }
  }
  return found;
}

/**
 * What undoing a change would do now. Anything others have built on since is
 * reported as a clash instead of being swept away.
 */
export function undoOps(family: Family, change: Pick<Change, 'ops'>): { fits: Op[]; clashes: Clash[] } {
  const result = checkOps(family, reverseOps(change.ops));
  const after = applyOps(family, result.fits);
  const fits: Op[] = [];
  const clashes = [...result.clashes];
  for (const op of result.fits) {
    if (op.set === null && referencesTo(after, op.table, op.id).length) {
      clashes.push({ op, field: '', expected: '', current: '', reason: 'in-use' });
    } else fits.push(op);
  }
  return { fits, clashes };
}

/** Removes a person with everything that would point at nothing. */
export function removePersonOps(family: Family, id: string): Op[] {
  const person = family.person.find((row) => row.id === id);
  if (!person) return [];
  const ops: Op[] = [];
  for (const event of family.event) if (event.personId === id) ops.push(removeOp('event', event));
  for (const link of family.parent) if (link.childId === id || link.parentId === id) ops.push(removeOp('parent', link));
  for (const union of family.union) {
    if (union.a !== id && union.b !== id) continue;
    ops.push(removeOp('union', union));
  }
  for (const mark of family.mark) {
    if (mark.personId !== id) continue;
    ops.push(editOp('mark', mark, { personId: '' })!);
  }
  for (const story of family.story) {
    const people = story.people.split(/\s+/).filter(Boolean);
    if (people.includes(id)) ops.push(editOp('story', story, { people: people.filter((other) => other !== id).join(' ') })!);
  }
  ops.push(removeOp('person', person));
  return ops;
}

/**
 * Rewrites steps so that they fit the family as it is now. Fields that clash
 * either keep the other person's words or take these ones.
 */
export function settleOps(family: Family, ops: Op[], useMine: boolean): Op[] {
  const settled: Op[] = [];
  for (const op of ops) {
    const row = rowsOf(family, op.table).find((item) => item.id === op.id);
    if (op.was === null) {
      if (!row) settled.push(op);
      continue;
    }
    if (!row) continue;
    if (op.set === null) {
      const { id: _, ...fields } = row;
      if (useMine || Object.keys(op.was).every((key) => row[key] === op.was![key])) settled.push({ ...op, was: fields as Op['was'] });
      continue;
    }
    const keys = Object.keys(op.set).filter((key) => row[key] !== op.set![key] && (useMine || row[key] === op.was![key]));
    if (keys.length) settled.push({ ...op, set: Object.fromEntries(keys.map((key) => [key, op.set![key]!])), was: Object.fromEntries(keys.map((key) => [key, row[key]!])) as Op['was'] });
  }
  return settled;
}
