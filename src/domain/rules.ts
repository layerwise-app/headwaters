import { compareDates, parseDate } from './dates';
import { ancestorsOf, birthText, deathText, eventsOf, firstName, fullName, indexFamily, type Index } from './family';
import { applyOps } from './changes';
import type { Family, Op, ParentKind } from './types';

export type Problem = { level: 'impossible' | 'unlikely'; text: string; people: string[] };

/** The oldest and youngest a parent could have been, in whole years. */
function gapYears(before: string, after: string): { min: number; max: number } | null {
  const a = parseDate(before);
  const b = parseDate(after);
  if (!a || !b) return null;
  return { min: (b.earliest - a.latest) / 365.25, max: (b.latest - a.earliest) / 365.25 };
}

function own(name: string): string {
  return name.endsWith('s') ? `${name}'` : `${name}'s`;
}

function checkLink(index: Index, childId: string, parentId: string, kind: ParentKind, problems: Problem[]) {
  const child = index.people.get(childId);
  const parent = index.people.get(parentId);
  if (!child || !parent) return;
  const people = [childId, parentId];
  const add = (level: Problem['level'], text: string) => problems.push({ level, text, people });
  if (childId === parentId) return add('impossible', `${fullName(child)} can't be their own parent.`);
  if (kind !== 'birth') return;
  const gap = gapYears(birthText(index, parentId), birthText(index, childId));
  const role = parent.sex === 'female' ? 'mother' : parent.sex === 'male' ? 'father' : 'parent';
  if (gap && gap.max < 0) {
    add('impossible', `${fullName(parent)} was born after ${fullName(child)}, so can't be the birth ${role}.`);
  } else if (gap && gap.max < 13) {
    add('unlikely', `${firstName(parent)} would have been ${Math.max(0, Math.floor(gap.max))} or younger when ${firstName(child)} was born.`);
  } else if (gap && gap.min > (parent.sex === 'male' ? 80 : 52)) {
    add('unlikely', `${firstName(parent)} would have been at least ${Math.floor(gap.min)} when ${firstName(child)} was born.`);
  }
  const after = gapYears(deathText(index, parentId), birthText(index, childId));
  if (after && after.min > (parent.sex === 'male' ? 0.85 : 0.01)) {
    add('unlikely', `${firstName(child)} was born after ${own(firstName(parent))} death.`);
  }
}

function checkPerson(index: Index, id: string, problems: Problem[]) {
  const person = index.people.get(id);
  if (!person) return;
  const births = eventsOf(index, id, 'birth');
  const deaths = eventsOf(index, id, 'death');
  // Only impossible when no pairing of the recorded versions works.
  const orders = deaths.flatMap((death) => births.map((birth) => compareDates(death.date, birth.date)));
  if (orders.length && orders.every((order) => order === 'before')) {
    problems.push({ level: 'impossible', text: `${fullName(person)} can't have died before being born.`, people: [id] });
  }
  const life = gapYears(birthText(index, id), deathText(index, id));
  if (life && life.min > 115) {
    problems.push({ level: 'unlikely', text: `${firstName(person)} would have lived at least ${Math.floor(life.min)} years.`, people: [id] });
  }
  for (const union of index.unionsOf.get(id) ?? []) {
    if (union.a === union.b) problems.push({ level: 'impossible', text: `${fullName(person)} can't be their own partner.`, people: [id] });
    const age = gapYears(birthText(index, id), union.start);
    if (age && age.max < 0) problems.push({ level: 'impossible', text: `${firstName(person)} can't have married before being born.`, people: [id] });
    else if (age && age.max < 14) problems.push({ level: 'unlikely', text: `${firstName(person)} would have married at ${Math.floor(age.max)} or younger.`, people: [id] });
  }
}

/** Problems in part of the family, or everywhere when no people are named. */
export function findProblems(family: Family, only?: Set<string>): Problem[] {
  const index = indexFamily(family);
  const problems: Problem[] = [];
  const near = (id: string) => !only || only.has(id);
  for (const link of family.parent) {
    if (near(link.childId) || near(link.parentId)) checkLink(index, link.childId, link.parentId, link.kind, problems);
  }
  for (const person of family.person) {
    if (!near(person.id)) continue;
    checkPerson(index, person.id, problems);
    if (ancestorsOf(index, person.id).size && loops(index, person.id)) {
      problems.push({ level: 'impossible', text: `${fullName(person)} can't be their own ancestor.`, people: [person.id] });
    }
    const births = (index.parentsOf.get(person.id) ?? []).filter((link) => link.kind === 'birth');
    if (births.length > 2) {
      problems.push({ level: 'unlikely', text: `${firstName(person)} has ${births.length} birth parents recorded. Is 1 of them a step or adoptive parent?`, people: [person.id] });
    }
  }
  const seen = new Set<string>();
  return problems.filter((problem) => !seen.has(problem.text) && seen.add(problem.text));
}

function loops(index: Index, id: string): boolean {
  const seen = new Set<string>();
  const queue = [id];
  while (queue.length) {
    for (const link of index.parentsOf.get(queue.pop()!) ?? []) {
      if (link.parentId === id) return true;
      if (!seen.has(link.parentId)) {
        seen.add(link.parentId);
        queue.push(link.parentId);
      }
    }
  }
  return false;
}

/** People whose record a set of steps touches. */
export function peopleIn(family: Family, ops: Op[]): Set<string> {
  const people = new Set<string>();
  const add = (value: unknown) => typeof value === 'string' && value && people.add(value);
  for (const op of ops) {
    if (op.table === 'person') add(op.id);
    const row = (family[op.table] as { id: string }[]).find((item) => item.id === op.id) as Record<string, unknown> | undefined;
    for (const fields of [op.set, op.was, row]) {
      if (!fields) continue;
      for (const key of ['childId', 'parentId', 'personId', 'a', 'b']) add(fields[key]);
    }
  }
  return people;
}

/** What a change would bring in. Problems that were already there don't count. */
export function newProblems(before: Family, ops: Op[]): Problem[] {
  const after = applyOps(before, ops);
  const people = peopleIn(after, ops);
  const old = new Set(findProblems(before, people).map((problem) => problem.text));
  return findProblems(after, people).filter((problem) => !old.has(problem.text));
}
