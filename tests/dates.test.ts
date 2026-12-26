import { describe, expect, test } from 'vitest';
import { ageAt, compareDates, contradicts, formatAge, formatDate, parseDate, shortYear, sortByDate, dayNumber } from '~/domain/dates';

describe('reading dates', () => {
  test.each([
    ['1890', '1890'], ['about 1890', 'about 1890'], ['c. 1890', 'about 1890'], ['abt 1890', 'about 1890'], ['1890?', 'about 1890'],
    ['before 1912', 'before 1912'], ['bef. 1912', 'before 1912'], ['after 1945', 'after 1945'],
    ['between 1901 and 1904', 'between 1901 and 1904'], ['1901-1904', 'between 1901 and 1904'], ['between 1904 and 1901', 'between 1901 and 1904'],
    ['spring 1945', 'spring 1945'], ['Spring of 1945', 'spring 1945'], ['autumn 1945', 'fall 1945'], ['1890s', 'the 1890s'],
    ['May 14, 2026', 'May 14, 2026'], ['14 May 2026', 'May 14, 2026'], ['2026-05-14', 'May 14, 2026'], ['5/14/2026', 'May 14, 2026'], ['may 2026', 'May 2026'],
    ['about May 1890', 'about May 1890'], ['before June 1, 1900', 'before June 1, 1900'],
    ['the year of the flood', 'the year of the flood'], ['February 30, 1900', 'February 30, 1900'], ['', '']
  ])('%s', (raw, clean) => expect(formatDate(raw)).toBe(clean));
  test('impossible days are not dates', () => {
    expect(parseDate('February 30, 1900')).toBeNull();
    expect(parseDate('February 29, 1904')).not.toBeNull();
    expect(parseDate('nonsense')).toBeNull();
  });
  test('winter runs into the next year', () => {
    const winter = parseDate('winter 1956')!;
    expect(winter.earliest).toBe(dayNumber(1956, 12, 1));
    expect(winter.latest).toBe(dayNumber(1957, 2, 28));
  });
});

describe('honest comparing', () => {
  test.each([
    ['1890', '1891', 'before'], ['1891', '1890', 'after'], ['about 1890', '1891', 'unclear'], ['about 1890', '1900', 'before'],
    ['before 1912', '1912', 'before'], ['before 1912', '1905', 'unclear'], ['after 1945', '1945', 'after'], ['after 1945', '1950', 'unclear'],
    ['between 1901 and 1904', '1905', 'before'], ['between 1901 and 1904', '1903', 'unclear'], ['spring 1945', 'June 1945', 'before'], ['spring 1945', '1945', 'unclear'],
    ['May 14, 1968', 'May 14, 1968', 'same'], ['1890', '1890', 'unclear'], ['the flood', '1890', 'unclear']
  ])('%s and %s: %s', (a, b, order) => expect(compareDates(a, b)).toBe(order));
  test('2 sources can disagree', () => {
    expect(contradicts('November 19, 1893', 'November 19, 1895')).toBe(true);
    expect(contradicts('about 1869', '1872')).toBe(false);
  });
  test('lists keep undated things last', () => {
    expect(['', '1950', 'spring 1945', 'about 1890', 'before 1912', '1945'].sort(sortByDate)).toEqual(['about 1890', 'before 1912', 'spring 1945', '1945', '1950', '']);
  });
});

test('ages say how sure they are', () => {
  expect(formatAge(ageAt('May 14, 1968', 'May 13, 1998')!)).toBe('29');
  expect(formatAge(ageAt('1890', '1931')!)).toBe('40 or 41');
  expect(formatAge(ageAt('about 1890', '1931')!)).toBe('about 41');
  expect(ageAt('before 1890', '1931')).toBeNull();
});
test('short years for the map', () => {
  expect(['1890', 'about 1890', 'before 1912', 'after 1938', 'between 1901 and 1904', 'October 1896', '1890s'].map(shortYear)).toEqual(['1890', 'c. 1890', 'bef. 1912', 'aft. 1938', '1901/04', '1896', '1890s']);
});
