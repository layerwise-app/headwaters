import { formatDate } from './dates';
import { FIELDS, TABLES, type Fields, type Op, type TableName } from './types';

/**
 * Plain text only: scripts, tags, and control characters are removed. Runs
 * until nothing changes, so pieces can't join into a new tag.
 */
export function cleanText(value: string): string {
  let text = value.normalize('NFC');
  const settle = (step: (current: string) => string) => {
    for (let next = step(text); next !== text; next = step(text)) text = next;
  };
  // eslint-disable-next-line no-control-regex
  settle((current) => current.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, ''));
  settle((current) => {
    // Whole blocks first, until none is left, then any single tag.
    const blocks = current.replace(/<(script|style|iframe|object|svg|math|template|noscript)\b(?:(?!<\1\b)[\s\S])*?(?:<\/\1\s*>|$)/gi, '').replace(/<!--[\s\S]*?(?:-->|$)/g, '');
    return blocks !== current ? blocks : current.replace(/<\/?[a-z][^<>]*>/i, '');
  });
  return text.replace(/\r\n?/g, '\n').trim();
}

const DATE_FIELDS = new Set(['date', 'start', 'end']);
const ID = /^[a-z0-9][a-z0-9_+-]{0,79}$/;

/** Keeps known fields in the right shape, and throws on anything else. */
export function cleanOps(input: unknown, most = 4000): Op[] {
  if (!Array.isArray(input)) throw new Error('This change could not be read.');
  if (input.length > most) throw new Error(`A change can hold up to ${most} steps.`);
  return input.map((raw) => {
    const op = raw as Op;
    if (!op || !TABLES.includes(op.table) || typeof op.id !== 'string' || !ID.test(op.id)) throw new Error('This change could not be read.');
    if (!op.set && !op.was) throw new Error('This change could not be read.');
    return { table: op.table, id: op.id, set: op.set && cleanFields(op.table, op.set, op.was === null), was: op.was && cleanFields(op.table, op.was, false, true) };
  });
}

function cleanFields(table: TableName, fields: Fields, whole: boolean, raw = false): Fields {
  const specs = FIELDS[table] as Record<string, { type: string; max?: number; of?: string[] }>;
  const out: Fields = {};
  for (const [key, spec] of Object.entries(specs)) {
    const value = fields[key];
    if (value === undefined) {
      if (whole) out[key] = spec.type === 'number' ? 0 : spec.type === 'flag' ? false : '';
      continue;
    }
    if (spec.type === 'flag') out[key] = value === true;
    else if (spec.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('This change could not be read.');
      out[key] = value;
    } else {
      if (typeof value !== 'string') throw new Error('This change could not be read.');
      // Old values are compared with what is stored, so they stay untouched.
      const text = raw ? value : DATE_FIELDS.has(key) ? formatDate(cleanText(value)) : cleanText(value);
      if (spec.max && text.length > spec.max) throw new Error(`That text is too long. The limit is ${spec.max.toLocaleString('en-US')} characters.`);
      if (spec.of && !spec.of.includes(text)) throw new Error('This change could not be read.');
      out[key] = text;
    }
  }
  return out;
}
