// The river as a nested list, for keyboards, screen readers, and quick reading.
// Everyone appears once with their descendants; a second mention points back.

import { birthText, indexFamily, partnerIn } from './family';
import { sortByDate } from './dates';
import type { Family, ParentKind } from './types';

export type ListPartner = { id: string; repeat: boolean };
export type ListNode = {
  id: string;
  kind: ParentKind;
  /** Already listed with descendants somewhere above. */
  repeat: boolean;
  partners: ListPartner[];
  children: ListNode[];
};

export function familyList(family: Family): ListNode[] {
  const index = indexFamily(family);
  const seen = new Set<string>();
  const older = (a: string, b: string) => sortByDate(birthText(index, a), birthText(index, b)) || (a < b ? -1 : 1);
  const visit = (id: string, kind: ParentKind): ListNode => {
    if (seen.has(id)) return { id, kind, repeat: true, partners: [], children: [] };
    seen.add(id);
    const partners = [...new Set((index.unionsOf.get(id) ?? []).map((union) => partnerIn(union, id)))].filter((other) => index.people.has(other));
    const couple = [id, ...partners];
    const listed = partners.map((other) => {
      const repeat = seen.has(other) || (index.parentsOf.get(other) ?? []).length > 0;
      if (!repeat) seen.add(other);
      return { id: other, repeat };
    });
    const children = new Map<string, ParentKind>();
    for (const parent of couple.filter((other, n) => n === 0 || !listed[n - 1]!.repeat)) {
      for (const link of index.childrenOf.get(parent) ?? []) if (!children.has(link.childId)) children.set(link.childId, link.kind);
    }
    return { id, kind, repeat: false, partners: listed, children: [...children].sort((a, b) => older(a[0], b[0])).map(([child, how]) => visit(child, how)) };
  };
  const hasParents = (id: string) => (index.parentsOf.get(id) ?? []).length > 0;
  const people = family.person.map((person) => person.id).sort(older);
  const roots: ListNode[] = [];
  // Start where the water starts: people with no parents, whose partners have none either.
  for (const id of people) {
    if (seen.has(id) || hasParents(id)) continue;
    if ((index.unionsOf.get(id) ?? []).some((union) => hasParents(partnerIn(union, id)))) continue;
    roots.push(visit(id, 'birth'));
  }
  for (const id of people) if (!seen.has(id)) roots.push(visit(id, 'birth'));
  return roots;
}
