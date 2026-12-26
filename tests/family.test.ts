import { describe, expect, test } from 'vitest';
import { addOp, applyOps, checkOps, editOp, removePersonOps, undoOps } from '~/domain/changes';
import { cleanOps, cleanText } from '~/domain/clean';
import { findDuplicates, joinOps, notSameOps } from '~/domain/duplicates';
import { findGaps } from '~/domain/gaps';
import { exportGedcom, importGedcom } from '~/domain/gedcom';
import { indexFamily, fullName } from '~/domain/family';
import { isLiving, redactLiving } from '~/domain/privacy';
import { dayNumber } from '~/domain/dates';
import { newProblems, findProblems } from '~/domain/rules';
import { layoutRiver } from '~/domain/layout';
import { posterSvg } from '~/domain/poster';
import { blank, TABLES, type Family, type Op } from '~/domain/types';
import { sampleFamily } from '~/sample';
import { Builder, randomFamily } from './helpers';

const now = dayNumber(2026, 12, 26);

describe('the sample', () => {
  test('has the shapes of a real family', () => {
    expect(sampleFamily.person).toHaveLength(74);
    expect(sampleFamily.story).toHaveLength(30);
    expect(findProblems(sampleFamily)).toEqual([]);
    expect(sampleFamily.story.every((story) => story.body.length > 200 && story.teller)).toBe(true);
  });
});

describe('being your own ancestor', () => {
  const family = new Builder().person('ann').person('bea').person('cal').child('bea', ['ann']).child('cal', ['bea']).family;
  const link = (childId: string, parentId: string, kind: 'birth' | 'adoptive' = 'birth'): Op[] => [addOp('parent', blank('parent', { childId, parentId, kind }))];
  test('is refused at any distance and for any kind of parent', () => {
    for (const ops of [link('ann', 'cal'), link('ann', 'bea'), link('ann', 'ann'), link('ann', 'cal', 'adoptive')]) {
      expect(newProblems(family, ops).some((problem) => problem.level === 'impossible')).toBe(true);
    }
  });
  test('a second route to the same ancestor is fine', () => {
    expect(newProblems(family, link('cal', 'ann')).filter((problem) => problem.level === 'impossible')).toEqual([]);
  });
  test('the river still draws a family that arrives with a loop', () => {
    const loop = applyOps(family, link('ann', 'cal'));
    expect(layoutRiver(loop).bands.filter((band) => !band.dry)).toHaveLength(3);
  });
});

test('unlikely things are allowed with a warning', () => {
  const family = new Builder().person('mia', 'female', '1900').person('tom', '', '1909').family;
  const [problem] = newProblems(family, [addOp('parent', blank('parent', { childId: 'tom', parentId: 'mia' }))]);
  expect(problem).toMatchObject({ level: 'unlikely', text: 'Mia would have been 9 or younger when Tom was born.' });
});

describe('living people', () => {
  test('under 110 with no death recorded', () => {
    const family = new Builder().person('young', '', '1950').person('old', '', '1910').person('edge', '', '1917').person('gone', '', '1950', '1990').person('blank').person('vague', '', 'after 1900').person('granny').child('young', ['granny']).person('elder').person('kid', '', '1899').child('kid', ['elder']).family;
    const index = indexFamily(family);
    const living = family.person.filter((person) => isLiving(index, person.id, now)).map((person) => person.id);
    expect(living.sort()).toEqual(['blank', 'edge', 'granny', 'vague', 'young']);
  });

  const secret = hideAll(sampleFamily);
  const livingIds = secret.person.filter((person) => isLiving(indexFamily(secret), person.id, now)).map((person) => person.id);
  const redacted = redactLiving(secret, now);

  function traces(text: string) {
    const index = indexFamily(secret);
    const found: string[] = [];
    for (const id of livingIds) {
      const person = index.people.get(id)!;
      const names = [person.given, `${person.given} ${person.surname}`, person.nickname, person.nativeName, id].filter((name) => name.length > 2);
      for (const name of names) if (new RegExp(`(?<![\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u').test(text)) found.push(`${id}: ${name}`);
    }
    return found;
  }
  test('leave nothing behind in the data, the export, or the poster', () => {
    expect(livingIds.length).toBeGreaterThan(20);
    expect(traces(JSON.stringify([redacted.name, ...TABLES.map((table) => redacted[table])]))).toEqual([]);
    expect(traces(exportGedcom(redacted, '5.5.1'))).toEqual([]);
    expect(traces(exportGedcom(redacted, '7.0'))).toEqual([]);
    const river = layoutRiver(redacted);
    const poster = posterSvg(indexFamily(redacted), river, { title: redacted.name }).svg;
    expect(traces(poster)).toEqual([]);
    expect(poster).toContain('Living');
    expect(traces(JSON.stringify([...river.byId.keys()]) + JSON.stringify(river.links))).toEqual([]);
  });
  test('keep their place in the river and nothing else', () => {
    expect(redacted.person).toHaveLength(secret.person.length);
    const masked = redacted.person.filter((person) => person.given === 'Living');
    expect(masked).toHaveLength(livingIds.length);
    for (const person of masked) {
      expect(redacted.event.some((event) => event.personId === person.id)).toBe(false);
      expect(redacted.mark.some((mark) => mark.personId === person.id)).toBe(false);
      expect(redacted.story.some((story) => story.people.includes(person.id))).toBe(false);
      for (const union of redacted.union.filter((row) => row.a === person.id || row.b === person.id)) expect(union).toMatchObject({ start: '', end: '', placeId: '', kind: 'unknown' });
    }
  });
  test('show when the keeper turns it on for that person', () => {
    const one = applyOps(secret, [editOp('person', secret.person.find((person) => person.id === 'judit-fekete')!, { shown: true })!]);
    const view = redactLiving(one, now);
    expect(view.person.filter((person) => person.given === 'Judit')).toHaveLength(1);
    expect(JSON.stringify(view)).not.toContain('Naomi');
  });
  test('in random families', () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const family = randomFamily(seed, 50);
      const index = indexFamily(family);
      const view = redactLiving(family, now);
      const shown = new Set(view.person.map((person) => person.id));
      for (const person of family.person) expect(shown.has(person.id)).toBe(!isLiving(index, person.id, now));
    }
  });
});
function hideAll(family: Family): Family {
  return { ...family, person: family.person.map((person) => ({ ...person, shown: false })) };
}

describe('2 relatives at once', () => {
  const base = new Builder().person('rosa', 'female', '1900').family;
  const rosa = base.person[0]!;
  const aunt = [editOp('person', rosa, { nickname: 'Rosie' })!];
  const cousin = [editOp('person', rosa, { note: 'Sang alto.' })!];
  test('different fields both stay, and each can be undone alone', () => {
    const after = applyOps(applyOps(base, checkOps(base, aunt).fits), checkOps(applyOps(base, aunt), cousin).fits);
    expect(after.person[0]).toMatchObject({ nickname: 'Rosie', note: 'Sang alto.' });
    const undone = applyOps(after, undoOps(after, { ops: aunt }).fits);
    expect(undone.person[0]).toMatchObject({ nickname: '', note: 'Sang alto.' });
  });
  test('the same field asks instead of writing over', () => {
    const first = applyOps(base, aunt);
    const { fits, clashes } = checkOps(first, [editOp('person', rosa, { nickname: 'Rosita', birthSurname: 'Paz' })!]);
    expect(clashes).toMatchObject([{ field: 'nickname', expected: '', current: 'Rosie', reason: 'changed' }]);
    expect(fits).toMatchObject([{ set: { birthSurname: 'Paz' } }]);
  });
  test('undo never removes what someone else added on top', () => {
    const added = [addOp('person', blank('person', { id: 'newkid', given: 'Newkid' }))];
    const after = applyOps(applyOps(base, added), [addOp('event', blank('event', { personId: 'newkid', kind: 'birth', date: '1931' }))]);
    expect(undoOps(after, { ops: added })).toMatchObject({ fits: [], clashes: [{ reason: 'in-use' }] });
  });
  test('undoing a removal brings everything back', () => {
    const ops = removePersonOps(sampleFamily, 'jozef-varga');
    const without = applyOps(sampleFamily, ops);
    expect(without.person).toHaveLength(73);
    const back = applyOps(without, undoOps(without, { ops }).fits);
    for (const table of TABLES) expect(sorted(back[table]), table).toEqual(sorted(sampleFamily[table]));
  });
});
function sorted(rows: { id: string }[]) {
  return [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));
}

describe('scripts are removed', () => {
  test.each([
    ['<script>alert(1)</script>Rosa', 'Rosa'], ['Ro<b>sa</b>', 'Rosa'], ['<img src=x onerror=alert(1)>Rosa', 'Rosa'], ['<scr<script></script>ipt>alert(1)</script>Rosa', 'Rosa'],
    ['<svg/onload=alert(1)>', ''], ['<iframe src="//x"></iframe>Rosa', 'Rosa'], ['Rosa <3 Tom, 5 < 6', 'Rosa <3 Tom, 5 < 6'], ['<script>never closed', ''], ['<!-- x -->Rosa', 'Rosa'], ['a\u0000b\u202Ec', 'abc']
  ])('%s', (raw, clean) => expect(cleanText(raw)).toBe(clean));
  test('in every text field, and unknown fields are dropped', () => {
    const [op] = cleanOps([{ table: 'story', id: 'abc', was: null, set: { title: '<script>x</script>Hi', body: '<b>ok</b>', evil: 'x' } }]);
    expect(op!.set).toEqual({ title: 'Hi', body: 'ok', teller: '', date: '', people: '', sourceId: '' });
    expect(() => cleanOps([{ table: 'user', id: 'abc', was: null, set: {} }])).toThrow();
    expect(() => cleanOps([{ table: 'story', id: '../x', was: null, set: {} }])).toThrow();
  });
  test('and in a GEDCOM file', () => {
    const { family } = importGedcom('0 HEAD\n0 @I1@ INDI\n1 NAME Ann<script>alert(1)</script> /Lee/\n1 NOTE <img src=x onerror=alert(1)>Hi\n0 TRLR');
    expect(JSON.stringify(family)).not.toMatch(/<|alert/);
    expect(fullName(family.person[0])).toBe('Ann Lee');
  });
});

/** The same family with IDs replaced by what they point at. */
function shapeOf(family: Family) {
  const people = new Map(family.person.map((person, i) => [person.id, `#${i}`]));
  const places = new Map(family.place.map((place) => [place.id, place.name]));
  const sources = new Map(family.source.map((source) => [source.id, source.title]));
  const photos = new Map(family.photo.map((photo) => [photo.id, photo.file]));
  const swap = (key: string, value: unknown) => {
    if (typeof value !== 'string') return value;
    if (['personId', 'childId', 'parentId', 'a', 'b'].includes(key)) return people.get(value) ?? value;
    if (key === 'placeId') return places.get(value) ?? value;
    if (key === 'sourceId') return sources.get(value) ?? value;
    if (key === 'photoId') return photos.get(value) ?? value;
    if (key === 'people' || key === 'notSameAs') return value.split(' ').filter(Boolean).map((id) => people.get(id) ?? id).sort().join(' ');
    return value;
  };
  return Object.fromEntries(
    TABLES.map((table) => [table, (family[table] as object[]).map((row) => JSON.stringify(Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'id').map(([key, value]) => [key, swap(key, value)])))).sort()])
  );
}

describe('GEDCOM', () => {
  test.each(['5.5.1', '7.0'] as const)('%s comes back exactly as it left', (version) => {
    for (const family of [sampleFamily, ...Array.from({ length: 12 }, (_, i) => randomFamily(i + 1, 60))]) {
      const result = importGedcom(exportGedcom(family, version));
      expect(result.unread.slice(0, 5)).toEqual([]);
      expect(result.version).toBe(version);
      expect(result.family.name).toBe(family.name);
      const [before, after] = [shapeOf(family), shapeOf(result.family)];
      for (const table of TABLES) expect(after[table], table).toEqual(before[table]);
    }
  });
  test('5.5.1 lines stay within 255 characters', () => {
    expect(Math.max(...exportGedcom(sampleFamily, '5.5.1').split('\n').map((line) => line.length))).toBeLessThanOrEqual(255);
  });
  test('a file from another program: everything is read, listed, or kept', () => {
    const file = `0 HEAD\r\n1 SOUR OTHER\r\n1 GEDC\r\n2 VERS 5.5.1\r\n1 CHAR ANSEL\r\n0 @I1@ INDI\r\n1 NAME Ann Marie /Lee/\r\n2 NPFX Dr.\r\n1 SEX F\r\n1 BIRT\r\n2 DATE BET 1 JAN 1901 AND 1904\r\n2 PLAC Cork, , Ireland\r\n1 CENS\r\n2 DATE 1911\r\n1 NOTE A long\r\n2 CONC er note\r\n2 CONT in 2 lines\r\n1 _MILT Navy\r\n2 DATE 1918\r\n1 FAMS @F1@\r\n0 @I2@ INDI\r\n1 NAME Tom /Lee/\r\n0 @I3@ INDI\r\n1 NAME Kit /Lee/\r\n1 FAMC @F1@\r\n2 PEDI adopted\r\n0 @F1@ FAM\r\n1 HUSB @I2@\r\n1 WIFE @I1@\r\n1 CHIL @I3@\r\n1 MARR\r\n2 DATE (about harvest)\r\nbroken line\r\n0 @Z@ _THING What is this\r\n0 TRLR`;
    const result = importGedcom(file);
    const { family } = result;
    expect(family.person.map(fullName)).toEqual(['Ann Marie Lee', 'Tom Lee', 'Kit Lee']);
    expect(family.event.map((event) => [event.kind, event.date])).toEqual([['birth', 'between January 1, 1901 and 1904'], ['other', '1911']]);
    expect(family.union[0]!.start).toBe('about harvest');
    expect(family.parent.map((link) => link.kind)).toEqual(['adoptive', 'adoptive']);
    expect(family.person[0]!.note).toContain('A longer note\nin 2 lines');
    expect(family.person[0]!.note).toContain('_MILT Navy');
    expect(result.unread.map((item) => item.text)).toEqual(expect.arrayContaining(['NPFX Dr.', expect.stringContaining('_MILT Navy'), 'broken line', '_THING What is this']));
    expect(result.warnings[0]).toContain('ANSEL');
  });
  test('something that is not GEDCOM is refused', () => expect(() => importGedcom('hello')).toThrow(/not a GEDCOM/));
});

describe('duplicates', () => {
  const family = new Builder().person('jozef', 'male', '1911', '', { surname: 'Varga' }).person('joe', 'male', 'about 1911', '', { surname: 'Varga', note: 'Crane operator.' }).person('kid', '', '1942').child('kid', ['joe']).person('other', 'male', '1960', '', { given: 'Jozef', surname: 'Varga' }).family;
  test('are found with reasons', () => {
    expect(findDuplicates(family)).toMatchObject([{ a: 'jozef', b: 'joe' }]);
    expect(findDuplicates(sampleFamily)).toEqual([]);
  });
  test('join without losing anything', () => {
    const after = applyOps(family, joinOps(family, 'jozef', 'joe'));
    expect(after.person.map((person) => person.id)).toEqual(['jozef', 'kid', 'other']);
    expect(after.person[0]!.note).toContain('Crane operator.');
    expect(after.person[0]!.note).toContain('Joe');
    expect(after.parent[0]!.parentId).toBe('jozef');
    expect(after.event.filter((event) => event.personId === 'jozef').map((event) => event.date)).toEqual(['1911', 'about 1911']);
  });
  test('stay apart once someone says so', () => {
    const after = applyOps(family, notSameOps(family.person[0]!, family.person[1]!));
    expect(findDuplicates(after)).toEqual([]);
  });
});

test('gaps become questions', () => {
  const questions = findGaps(sampleFamily).map((gap) => gap.question);
  expect(questions).toEqual(expect.arrayContaining(['How is Béla Varga related to the family?', 'Was Erzsébet Tóth born on November 19, 1893 or on November 19, 1895?', "Who was Andre Bell's mother?"]));
});
