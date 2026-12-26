import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { PlainList } from '~/app/ListView';
import { applyOps } from '~/domain/changes';
import { crossingsOf, linkShapes, shapeOf } from '~/domain/draw';
import { joinOps } from '~/domain/duplicates';
import { exportGedcom } from '~/domain/gedcom';
import { fullName, indexFamily } from '~/domain/family';
import { layoutRiver } from '~/domain/layout';
import { posterSvg } from '~/domain/poster';
import { isLiving, redactLiving } from '~/domain/privacy';
import { cutSheets, subsetFamily, withPartners } from '~/domain/subset';
import type { Family } from '~/domain/types';
import { sampleFamily } from '~/sample';
import { Builder, randomFamily } from './helpers';

const hidden: Family = { ...sampleFamily, person: sampleFamily.person.map((person) => ({ ...person, shown: false })) };
const index = indexFamily(hidden);
const living = hidden.person.filter((person) => isLiving(index, person.id));
const read = (path: string) => readFileSync(path, 'utf8');

describe('a page anyone can open', () => {
  test('has no living person in its source', () => {
    const html = renderToStaticMarkup(createElement(PlainList, { family: redactLiving(hidden) }));
    expect(html).toContain('János Varga');
    expect(html).toContain('Living');
    expect(living.length).toBeGreaterThan(20);
    for (const person of living) {
      expect(html).not.toContain(fullName(person));
      expect(html).not.toContain(person.id);
    }
  });
  test('says nothing about the family in its link preview', () => {
    for (const route of ['r/$token', 'ask/$token', 'join/$token']) {
      const source = read(`src/routes/${route}.tsx`);
      const head = source.slice(source.indexOf('  head: ('), source.indexOf('  component:'));
      expect(head).toContain('noindex: true');
      expect(head).not.toMatch(/loaderData|params|family\.\w/);
    }
  });
  test('never loads the unhidden sample into the browser', () => {
    for (const file of ['src/routes/index.tsx', 'src/routes/river.tsx', 'src/app/RiverApp.tsx', 'src/app/store.ts']) expect(read(file)).not.toMatch(/from '~\/sample'/);
  });
});

describe('paper', () => {
  test('holds only the people who were chosen', () => {
    const some = new Set(['jozef-varga', 'dorothy-corkum', 'peg-varga']);
    const part = subsetFamily(sampleFamily, some);
    const svg = posterSvg(indexFamily(part), layoutRiver(part), { title: 'Part' }).svg;
    expect(part.person).toHaveLength(3);
    expect(svg).toContain('Jozef');
    for (const name of ['János', 'Rudy', 'Ilona']) expect(svg).not.toContain(name);
    expect(part.event.every((event) => some.has(event.personId))).toBe(true);
    expect(withPartners(sampleFamily, new Set(['jozef-varga'])).has('dorothy-corkum')).toBe(true);
  });
  test('sheets cover the whole poster and overlap by the same strip', () => {
    for (const across of [1, 2, 3, 5]) {
      const poster = { width: 1200, height: 1900 };
      const { sheets, scale, rows, columns } = cutSheets(poster, { width: 8.5, height: 11 }, across);
      expect(sheets).toHaveLength(rows * columns);
      const right = Math.max(...sheets.map((sheet) => sheet.x + sheet.width));
      const low = Math.max(...sheets.map((sheet) => sheet.y + sheet.height));
      expect(right).toBeCloseTo(poster.width, 3);
      expect(low).toBeGreaterThanOrEqual(poster.height - 0.01);
      if (across > 1) expect((sheets[0]!.x + sheets[0]!.width - sheets[1]!.x) * scale).toBeCloseTo(0.4, 5);
    }
  });
});

describe('names on the water', () => {
  test('step below a channel that crosses their stream', () => {
    const river = layoutRiver(sampleFamily);
    const people = indexFamily(sampleFamily);
    const crossings = crossingsOf(river, linkShapes(river));
    expect(crossings.size).toBeGreaterThan(0);
    for (const [id, heights] of crossings) {
      const shape = shapeOf(river, river.byId.get(id)!, people, heights);
      if (!shape.label) continue;
      const from = shape.top + shape.label.drop;
      expect(heights.filter((y) => y > from - 2 && y < from + shape.label!.length * 0.6)).toEqual([]);
    }
  });
  test('colors stand for surnames until enough places are known', () => {
    const family = new Builder().person('a', 'male', '1900', '1970', { surname: 'Tull' }).person('b', 'female', '1902', '1980', { surname: 'Hollis' }).union('a', 'b').family;
    const river = layoutRiver(family);
    expect(river.colorBy).toBe('surname');
    expect(river.byId.get('a')!.regions[0]!.region).toBe('Tull');
    expect(layoutRiver(sampleFamily).colorBy).toBe('place');
  });
});

test('a hidden parent is not asked about by name', () => {
  const family = new Builder().person('mom', 'female', '1960').person('dad', 'male', '1950', '2010').person('kid', '', '1985', '2005').child('kid', ['mom', 'dad']).family;
  const view = redactLiving(family);
  const beds = [...layoutRiver(view).byId.values()].filter((band) => band.dry);
  expect(beds).toEqual([]);
  expect(JSON.stringify(view)).not.toContain('Mom');
});

test('joining 2 people says the same birth once, and keeps the fuller one', () => {
  const family = new Builder().person('ann', 'female', 'March 4, 1921').person('anna', 'female', 'March 4, 1921').family;
  family.event[1]!.placeId = 'duluth';
  const after = applyOps(family, joinOps(family, 'ann', 'anna'));
  expect(after.event).toHaveLength(1);
  expect(after.event[0]).toMatchObject({ personId: 'ann', placeId: 'duluth' });
});

test('a random family with living people keeps them out of its files', () => {
  for (let seed = 1; seed <= 20; seed += 1) {
    const family = randomFamily(seed, 40);
    family.person.forEach((person) => (person.nickname = `nick-${person.id}-`));
    const people = indexFamily(family);
    const view = redactLiving(family);
    const text = exportGedcom(view, '7.0') + posterSvg(indexFamily(view), layoutRiver(view), { title: 'x' }).svg;
    for (const person of family.person) if (isLiving(people, person.id)) expect(text).not.toContain(person.nickname);
  }
});
