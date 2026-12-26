import { describe, expect, test } from 'vitest';
import { relate, relationSentence } from '~/domain/kin';
import { indexFamily } from '~/domain/family';
import { sampleFamily } from '~/sample';
import { Builder } from './helpers';

// Anna is the person asking. Everyone else is named for this table.
const b = new Builder();
const f = (id: string) => b.person(id, 'female');
const m = (id: string) => b.person(id, 'male');
['anna', 'mother', 'sister', 'halfsis', 'grandma', 'grandma2', 'greatgran', 'gggran', 'ggggran', 'aunt', 'cousin', 'cousinkid', 'cousingrandkid', 'greataunt', 'halfgreataunt', 'secondcousin', 'secondcousinkid', 'daughter', 'granddaughter', 'greatgranddaughter', 'niece', 'greatniece', 'stepmother', 'stepsister', 'wifey', 'adoptive', 'adoptedsis', 'fostermum', 'dil', 'sil', 'auntbymarriage', 'halfniece', 'gggaunt', 'mil', 'adoptedgirl', 'stepgran', 'halfcousin', 'thirdcousin', 'bosss', 'exwife'].forEach(f);
['father', 'brother', 'halfbro', 'grandpa', 'greatgrandpa', 'uncle', 'husband', 'son', 'grandson', 'nephew', 'halfuncle', 'stepfather', 'stepson', 'fil', 'bil', 'ex', 'sonspartner', 'grandsinlaw', 'hgrandpa', 'halfgreatdad', 'coparent', 'ourkid', 'fosterson', 'otherman', 'uncledad'].forEach(m);
b.person('sib').person('kid').person('par');
b.child('anna', ['mother', 'father']).child('sister', ['mother', 'father']).child('brother', ['mother', 'father']).child('sib', ['mother', 'father']);
b.child('halfsis', ['mother', 'otherman']).child('halfbro', ['father', 'bosss']);
b.child('mother', ['grandma', 'grandpa']).child('aunt', ['grandma', 'grandpa']).child('uncle', ['grandma', 'grandpa']);
b.child('grandma', ['greatgran', 'greatgrandpa']).child('greataunt', ['greatgran', 'greatgrandpa']);
b.child('halfgreataunt', ['halfgreatdad', 'greatgran']);
b.child('greatgran', ['gggran']).child('gggaunt', ['gggran']).child('gggran', ['ggggran']);
b.child('halfuncle', ['grandma', 'uncledad']).child('halfcousin', ['halfuncle']);
b.child('cousin', ['aunt']).child('cousinkid', ['cousin']).child('cousingrandkid', ['cousinkid']);
b.child('secondcousin', ['par']).child('par', ['greataunt']).child('secondcousinkid', ['secondcousin']);
b.person('gga', 'female').person('ggb', 'female').child('gga', ['gggaunt']).child('ggb', ['gga']).child('thirdcousin', ['ggb']);
b.child('daughter', ['anna', 'husband']).child('son', ['anna', 'husband']).child('kid', ['anna', 'husband']);
b.child('granddaughter', ['daughter']).child('grandson', ['son']).child('greatgranddaughter', ['granddaughter']);
b.child('niece', ['sister']).child('nephew', ['brother']).child('greatniece', ['niece']).child('halfniece', ['halfsis']);
b.union('anna', 'husband').union('anna', 'ex', 'married', '1990').union('father', 'stepmother').child('stepsister', ['stepmother']);
b.child('stepson', ['husband', 'exwife']).union('husband', 'exwife', 'married', '1980');
b.child('husband', ['mil', 'fil']).child('bil', ['mil', 'fil']).child('sil', ['mil', 'fil']).child('fil', ['hgrandpa']);
b.union('son', 'dil').union('granddaughter', 'grandsinlaw').union('uncle', 'auntbymarriage').union('kid', 'sonspartner', 'partners');
b.child('anna', ['adoptive'], 'adoptive').child('adoptedsis', ['adoptive'], 'adoptive').child('anna', ['fostermum'], 'foster').child('fosterson', ['anna'], 'foster').child('adoptedgirl', ['anna'], 'adoptive');
b.child('ourkid', ['anna', 'coparent']).union('grandpa', 'stepgran');
b.child('mother', ['stepfather'], 'step');
b.child('father', ['grandma2']).person('wife2', 'female').union('sister', 'wifey').union('brother', 'wife2');
const index = indexFamily(b.family);

const table: [string, string][] = [
  ['mother', 'mother'], ['father', 'father'], ['sister', 'sister'], ['brother', 'brother'], ['sib', 'sibling'],
  ['halfsis', 'half-sister'], ['halfbro', 'half-brother'],
  ['grandma', 'grandmother'], ['grandpa', 'grandfather'], ['greatgran', 'great-grandmother'], ['greatgrandpa', 'great-grandfather'],
  ['gggran', 'great-great-grandmother'], ['ggggran', '3rd great-grandmother'],
  ['aunt', 'aunt'], ['uncle', 'uncle'], ['greataunt', 'great-aunt'], ['halfgreataunt', 'grandmother\'s half-sister'], ['halfuncle', 'mother\'s half-brother'],
  ['gggaunt', 'great-great-aunt'],
  ['cousin', '1st cousin'], ['cousinkid', '1st cousin once removed'], ['cousingrandkid', '1st cousin 2 times removed'],
  ['par', '1st cousin once removed'], ['secondcousin', '2nd cousin'], ['secondcousinkid', '2nd cousin once removed'], ['thirdcousin', '3rd cousin'],
  ['halfcousin', 'half-1st cousin'],
  ['daughter', 'daughter'], ['son', 'son'], ['kid', 'child'], ['granddaughter', 'granddaughter'], ['grandson', 'grandson'], ['greatgranddaughter', 'great-granddaughter'],
  ['niece', 'niece'], ['nephew', 'nephew'], ['greatniece', 'great-niece'], ['halfniece', 'half-sister\'s daughter'],
  ['husband', 'husband'], ['ex', 'former husband'], ['coparent', 'co-parent'],
  ['stepmother', 'stepmother'], ['stepsister', 'stepsister'], ['stepson', 'stepson'], ['stepgran', 'step-grandmother'.replace('step-g', 'stepg')],
  ['adoptive', 'adoptive mother'], ['adoptedsis', 'adoptive sister'], ['adoptedgirl', 'adoptive daughter'], ['fostermum', 'foster mother'], ['fosterson', 'foster son'],
  ['mil', 'mother-in-law'], ['fil', 'father-in-law'], ['bil', 'brother-in-law'], ['sil', 'sister-in-law'], ['wifey', 'sister-in-law'],
  ['dil', 'daughter-in-law'], ['grandsinlaw', 'granddaughter\'s husband'], ['sonspartner', 'child\'s partner'],
  ['auntbymarriage', 'aunt by marriage'], ['hgrandpa', 'husband\'s grandfather'], ['grandma2', 'grandmother']
];

describe('names of relationships', () => {
  test('the table holds at least 60', () => expect(new Set(table.map(([id]) => id)).size).toBeGreaterThanOrEqual(60));
  test.each(table)('%s is Anna\'s %s', (id, term) => {
    expect(relate(index, 'anna', id)?.term).toBe(term);
  });
});

test('sentences', () => {
  const sample = indexFamily(sampleFamily);
  expect(relationSentence(sample, 'judit-fekete', 'ilona-varga', 'judit-fekete')).toBe('Ilona is your grandmother\'s half-sister.');
  expect(relationSentence(sample, 'raymond-bell', 'daniel-varga-bell')).toBe('Daniel is Raymond\'s adoptive son.');
  expect(relationSentence(sample, 'clara-whitlock', 'hannah-lind')).toBe('Hannah is Clara\'s wife.');
  expect(relationSentence(sample, 'karen-varga', 'mark-varga')).toBe('Mark is Karen\'s half-brother.');
  expect(relationSentence(sample, 'karen-varga', 'carol-dietz')).toBe('Carol is Karen\'s stepmother.');
  expect(relationSentence(sample, 'peg-varga', 'bela-varga')).toBe('Nobody has found a way from Margaret to Béla yet.');
  expect(relationSentence(sample, 'peg-varga', 'peg-varga', 'peg-varga')).toBe('That is you.');
});

test('the way is walked from the first person to the second', () => {
  const way = relate(indexFamily(sampleFamily), 'judit-fekete', 'ilona-varga')!;
  expect(way.path).toEqual(['judit-fekete', 'maria-toth', 'erzsebet-varga', 'janos-varga', 'ilona-varga']);
  expect(way.shared).toEqual(['janos-varga']);
  expect(way.trail).toHaveLength(4);
});
