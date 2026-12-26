// Dates the way families know them: "about 1890", "before 1912",
// "between 1901 and 1904", "spring 1945". Each one becomes the earliest and
// latest day it could mean, so comparing never pretends to know more.

export type FuzzyDate = {
  kind: 'exact' | 'about' | 'before' | 'after' | 'between';
  /** Days since January 1, 1970. Infinite when that side is open. */
  earliest: number;
  latest: number;
  /** Clean American English. */
  text: string;
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SEASONS: Record<string, [number, number]> = { spring: [3, 5], summer: [6, 8], fall: [9, 11], autumn: [9, 11], winter: [12, 14] };
/** How far "about" reaches on each side, in years. */
export const ABOUT_YEARS = 3;

export function dayNumber(year: number, month = 1, day = 1): number {
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year + (month > 12 ? 1 : 0), (month - 1) % 12, day);
  return Math.round(date.getTime() / 86_400_000);
}
export function yearOf(day: number): number {
  return new Date(day * 86_400_000).getUTCFullYear();
}
/** A day as a decimal year, for placing on the map. */
export function decimalYear(day: number): number {
  const year = yearOf(day);
  const start = dayNumber(year);
  return year + (day - start) / (dayNumber(year + 1) - start);
}
export function today(): number {
  return Math.floor(Date.now() / 86_400_000);
}

type Span = { from: number; to: number; text: string };

function monthIndex(word: string): number {
  const key = word.toLowerCase().replace('.', '');
  if (key.length < 3) return -1;
  return MONTHS.findIndex((month) => month.toLowerCase().startsWith(key === 'sept' ? 'sep' : key));
}
function daySpan(year: number, month: number, day: number): Span | null {
  if (month < 1 || month > 12 || day < 1) return null;
  const value = dayNumber(year, month, day);
  const check = new Date(value * 86_400_000);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month - 1) return null;
  return { from: value, to: value, text: `${MONTHS[month - 1]} ${day}, ${year}` };
}
function monthSpan(year: number, month: number): Span {
  const last = month === 12 ? dayNumber(year + 1) - 1 : dayNumber(year, month + 1) - 1;
  return { from: dayNumber(year, month), to: last, text: `${MONTHS[month - 1]} ${year}` };
}

function parseSpan(raw: string): Span | null {
  const text = raw.trim().replace(/\s+/g, ' ');
  let m: RegExpExecArray | null;
  if ((m = /^(\d{3,4})$/.exec(text))) {
    const year = Number(m[1]);
    if (year < 100) return null;
    return { from: dayNumber(year), to: dayNumber(year + 1) - 1, text: String(year) };
  }
  if ((m = /^(?:the )?(\d{3})0'?s$/i.exec(text))) {
    const year = Number(m[1]) * 10;
    return { from: dayNumber(year), to: dayNumber(year + 10) - 1, text: `the ${year}s` };
  }
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text))) return daySpan(+m[1]!, +m[2]!, +m[3]!);
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text))) return daySpan(+m[3]!, +m[1]!, +m[2]!);
  if ((m = /^(\d{4})-(\d{2})$/.exec(text)) && +m[2]! >= 1 && +m[2]! <= 12) return monthSpan(+m[1]!, +m[2]!);
  if ((m = /^([a-z.]+) (\d{1,2})(?:st|nd|rd|th)?,? (\d{3,4})$/i.exec(text))) {
    const month = monthIndex(m[1]!);
    return month < 0 ? null : daySpan(+m[3]!, month + 1, +m[2]!);
  }
  if ((m = /^(\d{1,2}) ([a-z.]+),? (\d{3,4})$/i.exec(text))) {
    const month = monthIndex(m[2]!);
    return month < 0 ? null : daySpan(+m[3]!, month + 1, +m[1]!);
  }
  if ((m = /^(?:the )?([a-z.]+)(?: of)?,? (\d{3,4})$/i.exec(text))) {
    const word = m[1]!.toLowerCase();
    const year = +m[2]!;
    const season = SEASONS[word];
    if (season) {
      const end = monthSpan(year + (season[1] > 12 ? 1 : 0), ((season[1] - 1) % 12) + 1).to;
      return { from: dayNumber(year, season[0]), to: end, text: `${word === 'autumn' ? 'fall' : word} ${year}` };
    }
    const month = monthIndex(word);
    return month < 0 ? null : monthSpan(year, month + 1);
  }
  return null;
}

const cache = new Map<string, FuzzyDate | null>();

/** Reads a date, or returns null when the words can't be placed in time. */
export function parseDate(raw: string): FuzzyDate | null {
  const known = cache.get(raw);
  if (known !== undefined) return known;
  const value = read(raw);
  if (cache.size > 20_000) cache.clear();
  cache.set(raw, value);
  return value;
}

function read(raw: string): FuzzyDate | null {
  const text = raw.trim().replace(/[–—]/g, '-').replace(/\s+/g, ' ');
  if (!text) return null;
  let m: RegExpExecArray | null;
  if ((m = /^(?:between|bet\.?) (.+?) (?:and|&) (.+)$/i.exec(text) ?? /^(?:from )?(\d{4}) ?(?:-|to) ?(\d{4})$/i.exec(text))) {
    const a = parseSpan(m[1]!);
    const b = parseSpan(m[2]!);
    if (!a || !b) return null;
    const [first, second] = a.from <= b.from ? [a, b] : [b, a];
    return { kind: 'between', earliest: first.from, latest: second.to, text: `between ${first.text} and ${second.text}` };
  }
  if ((m = /^(?:before|bef\.?|by|until) (.+)$/i.exec(text))) {
    const span = parseSpan(m[1]!);
    return span && { kind: 'before', earliest: -Infinity, latest: span.from - 1, text: `before ${span.text}` };
  }
  if ((m = /^(?:after|aft\.?|since) (.+)$/i.exec(text))) {
    const span = parseSpan(m[1]!);
    return span && { kind: 'after', earliest: span.to + 1, latest: Infinity, text: `after ${span.text}` };
  }
  if ((m = /^(?:about|abt\.?|around|circa|ca\.?|c\.|roughly|est\.?|cal\.?) ?(.+)$/i.exec(text) ?? /^(\d{4}) ?\?$/.exec(text))) {
    const span = parseSpan(m[1]!);
    const reach = Math.round(ABOUT_YEARS * 365.25);
    return span && { kind: 'about', earliest: span.from - reach, latest: span.to + reach, text: `about ${span.text}` };
  }
  const span = parseSpan(text);
  return span && { kind: 'exact', earliest: span.from, latest: span.to, text: span.text };
}

/** Clean wording when it can be read, and the person's own words when not. */
export function formatDate(raw: string): string {
  return parseDate(raw)?.text ?? raw.trim();
}

/** The year as short as the map allows: "1890", "c. 1890", "bef. 1912". */
export function shortYear(raw: string): string {
  const date = parseDate(raw);
  if (!date) return raw.trim() ? '?' : '';
  if (date.kind === 'before') return `bef. ${yearOf(date.latest + 1)}`;
  if (date.kind === 'after') return `aft. ${yearOf(date.earliest - 1)}`;
  if (date.kind === 'between') return `${yearOf(date.earliest)}/${String(yearOf(date.latest)).slice(-2)}`;
  if (date.kind === 'about') return `c. ${yearOf(midDay(date))}`;
  const from = yearOf(date.earliest);
  return yearOf(date.latest) - from > 1 ? `${from}s` : String(from);
}

/** A best single day. Open dates sit just inside their known side. */
export function midDay(date: FuzzyDate): number {
  if (date.earliest === -Infinity) return date.latest;
  if (date.latest === Infinity) return date.earliest;
  return Math.floor((date.earliest + date.latest) / 2);
}

export type Order = 'before' | 'after' | 'same' | 'unclear';
/** Says "before" or "after" only when every possible reading agrees. */
export function compareDates(a: string, b: string): Order {
  const x = parseDate(a);
  const y = parseDate(b);
  if (!x || !y) return 'unclear';
  if (x.latest < y.earliest) return 'before';
  if (x.earliest > y.latest) return 'after';
  if (x.earliest === y.earliest && x.latest === y.latest && x.earliest === x.latest) return 'same';
  return 'unclear';
}

/** Whether 2 records of the same event can't both be right. */
export function contradicts(a: string, b: string): boolean {
  const order = compareDates(a, b);
  return order === 'before' || order === 'after';
}

/** For lists: undated last, otherwise by best day, then by the vaguer date. */
export function sortByDate(a: string, b: string): number {
  const x = parseDate(a);
  const y = parseDate(b);
  if (!x || !y) return x ? -1 : y ? 1 : 0;
  return midDay(x) - midDay(y) || x.latest - x.earliest - (y.latest - y.earliest) || 0;
}

export type Age = { min: number; max: number };
export function yearsBetween(fromDay: number, toDay: number): number {
  const a = new Date(fromDay * 86_400_000);
  const b = new Date(toDay * 86_400_000);
  const years = b.getUTCFullYear() - a.getUTCFullYear();
  const early = b.getUTCMonth() < a.getUTCMonth() || (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate());
  return early ? years - 1 : years;
}
/** Age on a date, as the youngest and oldest it could be. */
export function ageAt(birth: string, on: string): Age | null {
  const b = parseDate(birth);
  const d = parseDate(on);
  if (!b || !d || !Number.isFinite(b.earliest + b.latest + d.earliest + d.latest)) return null;
  const min = yearsBetween(b.latest, d.earliest);
  const max = yearsBetween(b.earliest, d.latest);
  return max < 0 ? null : { min: Math.max(0, min), max };
}
export function formatAge(age: Age): string {
  if (age.min === age.max) return String(age.min);
  if (age.max - age.min === 1) return `${age.min} or ${age.max}`;
  return `about ${Math.round((age.min + age.max) / 2)}`;
}
