// Adding someone from the river: 2 fields, and every link worked out here.

import { addOp } from './changes';
import { formatDate } from './dates';
import { indexFamily, partnerIn } from './family';
import { blank, type Family, type Op, type ParentKind, type Person } from './types';

export type AddKind = 'parent' | 'partner' | 'child' | 'sibling' | 'alone';
export type AddRequest = {
  kind: AddKind;
  /** The person it starts from. Empty for the first person. */
  anchorId: string;
  /** Either a new person, or someone already on the river. */
  name?: string;
  born?: string;
  existingId?: string;
  /** For a child: the other parent, or "" when that isn't known. */
  otherParentId?: string;
  parentKind?: ParentKind;
};

/** "Anna Varga" has a surname. "Anna" gets one only from close family. */
export function splitName(name: string, fallback = ''): { given: string; surname: string } {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { given: words[0] ?? '', surname: words.length ? fallback : '' };
  return { given: words.slice(0, -1).join(' '), surname: words[words.length - 1]! };
}

/** The partner a new child most likely belongs to: the only one, if there is only one. */
export function partnersOf(family: Family, id: string): string[] {
  const index = indexFamily(family);
  const ids = new Set<string>();
  for (const union of index.unionsOf.get(id) ?? []) ids.add(partnerIn(union, id));
  for (const link of index.childrenOf.get(id) ?? []) {
    for (const other of index.parentsOf.get(link.childId) ?? []) if (other.parentId !== id && other.kind === 'birth' && link.kind === 'birth') ids.add(other.parentId);
  }
  ids.delete('');
  return [...ids].filter((other) => index.people.has(other));
}

export function addRelativeOps(family: Family, request: AddRequest): { ops: Op[]; personId: string } {
  const index = indexFamily(family);
  const anchor = index.people.get(request.anchorId);
  const ops: Op[] = [];
  let personId = request.existingId ?? '';
  if (!personId) {
    const near = request.kind === 'child' || request.kind === 'sibling';
    const name = splitName(request.name ?? '', near ? anchor?.surname : '');
    const person: Person = blank('person', name);
    personId = person.id;
    ops.push(addOp('person', person));
    const date = formatDate(request.born ?? '');
    if (date) ops.push(addOp('event', blank('event', { personId, kind: 'birth', date })));
  }
  const parentKind = request.parentKind ?? 'birth';
  const link = (childId: string, parentId: string, kind: ParentKind) => {
    if ((index.parentsOf.get(childId) ?? []).some((item) => item.parentId === parentId)) return;
    ops.push(addOp('parent', blank('parent', { childId, parentId, kind })));
  };
  const join = (a: string, b: string) => {
    if ((index.unionsOf.get(a) ?? []).some((union) => partnerIn(union, a) === b)) return;
    ops.push(addOp('union', blank('union', { a, b, kind: 'unknown' })));
  };
  if (!anchor) return { ops, personId };
  if (request.kind === 'parent') {
    const known = (index.parentsOf.get(anchor.id) ?? []).filter((item) => item.kind === 'birth');
    link(anchor.id, personId, parentKind);
    if (parentKind === 'birth' && known.length === 1 && known[0]!.parentId !== personId) join(known[0]!.parentId, personId);
  } else if (request.kind === 'partner') {
    join(anchor.id, personId);
  } else if (request.kind === 'child') {
    link(personId, anchor.id, parentKind);
    if (request.otherParentId) link(personId, request.otherParentId, parentKind);
  } else if (request.kind === 'sibling') {
    const parents = (index.parentsOf.get(anchor.id) ?? []).filter((item) => item.kind === 'birth' || item.kind === 'adoptive' || item.kind === 'unknown');
    if (parents.length) parents.forEach((item) => link(personId, item.parentId, item.kind));
    else {
      // Siblings meet in a parent, even when nobody knows the name yet.
      const parent = blank('person', {});
      ops.push(addOp('person', parent));
      link(anchor.id, parent.id, 'birth');
      link(personId, parent.id, 'birth');
    }
  }
  return { ops, personId };
}
