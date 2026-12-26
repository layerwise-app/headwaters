import { describe, expect, test } from 'vitest';
import { above, besides, FOOT, introFits, introShows, wholeZoom } from '~/app/fit';
import { indexFamily } from '~/domain/family';
import { layoutRiver, yOf } from '~/domain/layout';
import { faceCrop, portraitOf, yearText } from '~/domain/portrait';
import { sampleFamily } from '~/sample';
import { randomFamily } from './helpers';

const index = indexFamily(sampleFamily);

describe('the whole river', () => {
  const windows = [[1440, 804], [1032, 804], [1280, 600], [1920, 984], [2560, 1344], [390, 739], [320, 480], [844, 250]] as const;
  test.each(windows)('fits a window of %i by %i, with the title', (width, height) => {
    const small = width < 640;
    const title = { width: small ? 340 : 240, height: small ? 90 : 34, top: 14 };
    for (const river of [layoutRiver(sampleFamily), layoutRiver(randomFamily(7, 300))]) {
      const zoom = wholeZoom(river, { width, height }, title, small);
      const left = besides(river, zoom, width);
      expect(above(river, zoom, left, title, small, true) + yOf(river, river.maxYear) * zoom + FOOT).toBeLessThanOrEqual(height + 0.5);
      expect(left + (river.right - river.left) * zoom).toBeLessThanOrEqual(width + 0.5);
      expect(zoom).toBeGreaterThan(0.02);
    }
  });
});

describe('portraits', () => {
  test('a photo of 1 person wins over a group, then the newest', () => {
    expect(portraitOf(index, 'margit-varga')?.photo.id).toBe('margit-1938');
    expect(portraitOf(index, 'rudy-medina')?.photo.id).toBe('sofa-2023');
    expect(portraitOf(index, 'peg-varga')).toBeNull();
  });
  test('the cut stays in the photo, holds the face, and leaves out the others', () => {
    for (const mark of sampleFamily.mark) {
      const photo = index.photos.get(mark.photoId)!;
      const others = index.marksIn.get(photo.id)!;
      const crop = faceCrop(photo, mark, others);
      expect(crop.left).toBeGreaterThanOrEqual(0);
      expect(crop.top).toBeGreaterThanOrEqual(0);
      expect(crop.left + crop.width).toBeLessThanOrEqual(1.0001);
      expect(crop.top + crop.height).toBeLessThanOrEqual(1.0001);
      expect((crop.width * photo.width) / (crop.height * photo.height)).toBeCloseTo(0.8, 3);
      const inside = others.filter((other) => other.x > crop.left && other.x < crop.left + crop.width && other.y > crop.top && other.y < crop.top + crop.height);
      expect(inside.map((other) => other.id)).toEqual([mark.id]);
    }
  });
  test('the year keeps its doubt', () => {
    expect(['summer 2025', 'about 1908', 'December 22, 1886', 'before May 1938', 'between 1930 and 1935', '1930s', ''].map(yearText)).toEqual(['2025', 'about 1908', '1886', 'before 1938', 'between 1930 and 1935', 'the 1930s', '']);
  });
});

describe('the intro steps aside', () => {
  const first = { zoom: 1, first: 1, width: 1280, small: false, below: false };
  test('it is full only in the first view, with room beside a panel', () => {
    expect(introFits(first)).toBe(true);
    expect(introFits({ ...first, width: 1280 - 408 })).toBe(true);
    expect(introFits({ ...first, zoom: 0.8 })).toBe(false);
    expect(introFits({ ...first, width: 768 - 408 })).toBe(false);
    expect(introFits({ ...first, width: 390, small: true })).toBe(true);
    expect(introFits({ ...first, width: 390, small: true, below: true })).toBe(false);
  });
  test('it is never cut by an edge, a panel, or the year line', () => {
    const title = { left: 68, top: 24, width: 400, height: 260 };
    const view = { left: 0, top: 0, width: 872, height: 624 };
    expect(introShows(title, view, null)).toBe(true);
    expect(introShows(title, { ...view, left: 69 }, null)).toBe(false);
    expect(introShows(title, { ...view, top: 25 }, null)).toBe(false);
    expect(introShows(title, { ...view, width: 460 }, null)).toBe(false);
    expect(introShows(title, { ...view, height: 200 }, null)).toBe(false);
    expect(introShows(title, view, 150)).toBe(false);
    expect(introShows(title, view, 400)).toBe(true);
  });
});
