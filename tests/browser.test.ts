import { describe, expect, it } from 'vitest';
import { addRelativeOps, partnersOf, splitName } from '~/domain/add';
import { applyOps, checkOps, editOp, settleOps } from '~/domain/changes';
import { indexFamily } from '~/domain/family';
import { familyList, type ListNode } from '~/domain/list';
import { relate } from '~/domain/kin';
import { emptyFamily } from '~/domain/types';
import { sampleFamily } from '~/sample';
import { randomFamily } from './helpers';

const names = (nodes: ListNode[]): string[] => nodes.flatMap((node) => (node.repeat ? [] : [node.id, ...node.partners.filter((partner) => !partner.repeat).map((partner) => partner.id), ...names(node.children)]));

describe('the nested list', () => {
  it('names everyone exactly once in the sample', () => {
    const list = names(familyList(sampleFamily));
    expect(list.length).toBe(74);
    expect(new Set(list).size).toBe(74);
  });
  it('loses nobody in 200 random families', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const family = randomFamily(seed);
      expect(names(familyList(family)).sort()).toEqual(family.person.map((person) => person.id).sort());
    }
  });
});

describe('adding from the river', () => {
  const start = addRelativeOps(emptyFamily('f', 'F'), { kind: 'alone', anchorId: '', name: 'Peg Varga', born: '1942' });
  const first = applyOps(emptyFamily('f', 'F'), start.ops);

  it('reads a name in 1 field', () => {
    expect(splitName('Ida May Crews')).toEqual({ given: 'Ida May', surname: 'Crews' });
    expect(splitName('Anna', 'Varga')).toEqual({ given: 'Anna', surname: 'Varga' });
    expect(splitName('Anna')).toEqual({ given: 'Anna', surname: '' });
  });
  it('joins 2 parents, and gives a child to both', () => {
    const mother = addRelativeOps(first, { kind: 'parent', anchorId: start.personId, name: 'Dot Corkum' });
    let family = applyOps(first, mother.ops);
    const father = addRelativeOps(family, { kind: 'parent', anchorId: start.personId, name: 'Jozef Varga' });
    family = applyOps(family, father.ops);
    expect(partnersOf(family, mother.personId)).toEqual([father.personId]);
    const child = addRelativeOps(family, { kind: 'child', anchorId: father.personId, otherParentId: mother.personId, name: 'John', born: '1944' });
    family = applyOps(family, child.ops);
    const index = indexFamily(family);
    expect(index.people.get(child.personId)!.surname).toBe('Varga');
    expect(relate(index, start.personId, child.personId)!.term).toBe('sibling');
  });
  it('gives siblings a parent to meet in, even without a name', () => {
    const sibling = addRelativeOps(first, { kind: 'sibling', anchorId: start.personId, name: 'Tom' });
    const index = indexFamily(applyOps(first, sibling.ops));
    expect(relate(index, start.personId, sibling.personId)).not.toBeNull();
  });
  it('can place someone who is already on the river', () => {
    const added = addRelativeOps(sampleFamily, { kind: 'child', anchorId: 'istvan-varga', existingId: 'bela-varga' });
    expect(added.ops.every((op) => op.table !== 'person')).toBe(true);
    expect(indexFamily(applyOps(sampleFamily, added.ops)).parentsOf.get('bela-varga')).toHaveLength(1);
  });
});

describe('settling a clash', () => {
  const person = sampleFamily.person[0]!;
  const mine = [editOp('person', person, { nickname: 'Jani', note: 'Mine' })!];
  const theirs = applyOps(sampleFamily, [editOp('person', person, { note: 'Theirs' })!]);
  it('keeps their words and saves the rest', () => {
    const ops = settleOps(theirs, mine, false);
    expect(checkOps(theirs, ops).clashes).toEqual([]);
    expect(applyOps(theirs, ops).person[0]).toMatchObject({ nickname: 'Jani', note: 'Theirs' });
  });
  it('uses mine only when asked', () => {
    const ops = settleOps(theirs, mine, true);
    expect(checkOps(theirs, ops).clashes).toEqual([]);
    expect(applyOps(theirs, ops).person[0]).toMatchObject({ nickname: 'Jani', note: 'Mine' });
  });
});
