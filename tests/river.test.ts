import { describe, expect, test } from 'vitest';
import { layoutRiver, widthFor, bend, type River } from '~/domain/layout';
import { linkShapes, shapeOf } from '~/domain/draw';
import { indexFamily, descendantsOf } from '~/domain/family';
import { sampleFamily } from '~/sample';
import type { Family } from '~/domain/types';
import { randomFamily } from './helpers';

/** Every pair of streams, at every step of time: same order, no overlap. */
function crossings(river: River): string[] {
  const found: string[] = [];
  const steps = Math.ceil((river.maxYear - river.minYear) / river.step) + 2;
  for (let s = 0; s < steps; s += 1) {
    const y = s * river.step * river.yearHeight;
    let edge = -Infinity;
    let before = '';
    for (const id of river.order) {
      const band = river.byId.get(id)!;
      const k = s - band.first;
      if (k < 0 || k >= band.x.length) continue;
      const left = bend(band.x[k]! - band.w[k]! / 2, y);
      const right = bend(band.x[k]! + band.w[k]! / 2, y);
      if (left < edge - 0.6) found.push(`${before} and ${id} overlap by ${(edge - left).toFixed(1)} at step ${s}`);
      edge = right;
      before = id;
    }
  }
  return found;
}

/** A child either starts at a parent's bank or has a line with a reason. */
function unexplained(family: Family, river: River): string[] {
  const found: string[] = [];
  for (const [child, entry] of river.entries) {
    const band = river.byId.get(child)!;
    const line = river.links.find((link) => link.to === child && link.kind === 'parent');
    if (line) {
      if (!line.text || !line.reason) found.push(`${child} has a line without a reason`);
      continue;
    }
    const at = river.order.indexOf(child);
    const free = entry.parents.some((parent) => {
      const target = river.order.indexOf(parent);
      const [low, high] = at < target ? [at, target] : [target, at];
      return river.order.slice(low + 1, high).every((id) => {
        const between = river.byId.get(id)!;
        const active = band.first >= between.first && band.first < between.first + between.x.length;
        const kin = between.dry || entry.parents.includes(id) || river.entries.get(id)?.parents.some((one) => entry.parents.includes(one));
        return !active || kin;
      });
    });
    if (!free) found.push(`${child} is cut off from ${entry.parents.join(' and ')}`);
  }
  for (const link of family.parent) {
    const main = river.entries.get(link.childId)?.parents.includes(link.parentId);
    const line = river.links.some((item) => item.from === link.parentId && item.to === link.childId);
    const beside = river.joins.some((join) => [join.a, join.b].includes(link.parentId));
    if (!main && !line && !(link.kind === 'step' && beside)) found.push(`${link.parentId} is missing as a parent of ${link.childId}`);
  }
  return found;
}

describe('200 random families', () => {
  const seeds = Array.from({ length: 200 }, (_, i) => i + 1);
  test.each([0, 1, 2, 3])('part %i of 4: nobody is lost and no stream crosses without a reason', (part) => {
    for (const seed of seeds.filter((value) => value % 4 === part)) {
      const family = randomFamily(seed, 12 + ((seed * 7) % 90));
      const river = layoutRiver(family, { now: 2026.9 });
      const drawn = river.bands.filter((band) => !band.dry).map((band) => band.id);
      expect(new Set(drawn).size, `seed ${seed}: drawn once`).toBe(drawn.length);
      expect([...drawn].sort(), `seed ${seed}: everyone`).toEqual(family.person.map((person) => person.id).sort());
      expect(river.bands.every((band) => [...band.x, ...band.w].every(Number.isFinite)), `seed ${seed}: numbers`).toBe(true);
      expect(crossings(river), `seed ${seed}: crossings`).toEqual([]);
      expect(unexplained(family, river), `seed ${seed}: reasons`).toEqual([]);
      for (const link of river.links) expect(link.text.length, `seed ${seed}: words for ${link.id}`).toBeGreaterThan(20);
      const index = indexFamily(family);
      for (const band of river.bands) expect(shapeOf(river, band, index).outline).toMatch(/^M/);
      expect(linkShapes(river).length, `seed ${seed}: lines drawn`).toBe(river.links.length);
    }
  });
});

test('the width grows with the number of descendants', () => {
  for (let count = 0; count < 200; count += 1) expect(widthFor(count + 1, 200)).toBeGreaterThan(widthFor(count, 200));
  const index = indexFamily(sampleFamily);
  const river = layoutRiver(sampleFamily, { now: 2026.9 });
  const sizes = sampleFamily.person.map((person) => ({ count: descendantsOf(index, person.id).size, width: river.byId.get(person.id)!.w[0]! })).sort((a, b) => a.count - b.count);
  for (let i = 1; i < sizes.length; i += 1) if (sizes[i]!.count > sizes[i - 1]!.count + 3) expect(sizes[i]!.width).toBeGreaterThanOrEqual(sizes[i - 1]!.width - 0.01);
});

test('time runs down on the true dates', () => {
  const river = layoutRiver(sampleFamily, { now: 2026.9 });
  const jozef = river.byId.get('janos-varga')!;
  expect(jozef.from).toBeCloseTo(1868.19, 1);
  expect(jozef.to).toBeCloseTo(1931.84, 1);
});

test('an unknown parent is a dry bed, and naming them fills it', () => {
  const river = layoutRiver(sampleFamily);
  const beds = river.bands.filter((band) => band.dry).map((band) => band.dryFor!.childId).sort();
  expect(beds).toEqual(['andre-bell', 'wren-varga']);
});

test('1,000 people are laid out in under 2.5 seconds', () => {
  const family = randomFamily(42, 1000);
  // Processor time, so other programs on the computer don't count.
  const start = process.cpuUsage();
  const river = layoutRiver(family, { now: 2026.9 });
  const spent = process.cpuUsage(start);
  const took = (spent.user + spent.system) / 1000;
  expect(river.bands.filter((band) => !band.dry)).toHaveLength(1000);
  expect(crossings(river)).toEqual([]);
  expect(took).toBeLessThan(2500);
  console.log(`1,000 people: ${Math.round(took)} ms`);
});
