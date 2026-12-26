import { blank, emptyFamily, type Family, type ParentKind, type Sex } from '~/domain/types';

/** A small seeded generator, so a failing family can be drawn again. */
export function random(seed: number) {
  let state = seed * 2654435761 + 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Builder {
  family: Family = emptyFamily('test', 'Test family');
  person(id: string, sex: Sex = '', born = '', died = '', extra: Partial<Family['person'][number]> = {}) {
    this.family.person.push(blank('person', { id, given: id[0]!.toUpperCase() + id.slice(1), surname: 'Test', sex, ...extra }));
    if (born) this.family.event.push(blank('event', { personId: id, kind: 'birth', date: born }));
    if (died) this.family.event.push(blank('event', { personId: id, kind: 'death', date: died }));
    return this;
  }
  union(a: string, b: string, kind: 'married' | 'partners' = 'married', end = '') {
    this.family.union.push(blank('union', { a, b, kind, end }));
    return this;
  }
  child(id: string, parents: string[], kind: ParentKind = 'birth') {
    for (const parentId of parents) this.family.parent.push(blank('parent', { childId: id, parentId, kind }));
    return this;
  }
}

/** A family with remarriage, lone parents, adoption, and people who marry back in. */
export function randomFamily(seed: number, size = 60): Family {
  const next = random(seed);
  const b = new Builder();
  const pick = <T,>(list: T[]) => list[Math.floor(next() * list.length)]!;
  const people: { id: string; sex: Sex; born: number }[] = [];
  const add = (born: number) => {
    const id = `p${people.length}`;
    const sex: Sex = next() < 0.5 ? 'female' : 'male';
    const life = next() < 0.12 ? Math.floor(next() * 20) : 45 + Math.floor(next() * 50);
    const roll = next();
    const text = roll < 0.12 ? '' : roll < 0.3 ? `about ${born}` : roll < 0.36 ? `between ${born - 2} and ${born + 3}` : String(born);
    b.person(id, sex, text, born + life < 2026 ? String(born + life) : '');
    const person = { id, sex, born };
    people.push(person);
    return person;
  };
  const founders = 2 + Math.floor(next() * 4);
  for (let i = 0; i < founders; i += 1) add(1840 + Math.floor(next() * 40));
  while (people.length < size) {
    const parent = pick(people);
    if (parent.born > 1998) {
      if (next() < 0.1) add(1850 + Math.floor(next() * 60));
      continue;
    }
    const old = next() < 0.12 ? people.filter((other) => other.id !== parent.id && Math.abs(other.born - parent.born) < 14) : [];
    const partner = old.length ? pick(old) : next() < 0.12 ? null : add(parent.born - 6 + Math.floor(next() * 12));
    if (partner && next() < 0.85) b.union(parent.id, partner.id, next() < 0.85 ? 'married' : 'partners', next() < 0.15 ? String(parent.born + 45) : '');
    const kids = Math.floor(next() * 5);
    let born = Math.max(parent.born, partner?.born ?? 0) + 20 + Math.floor(next() * 8);
    for (let k = 0; k < kids && people.length < size && born < 2024; k += 1) {
      const child = add(born);
      b.child(child.id, partner ? [parent.id, partner.id] : [parent.id], next() < 0.06 ? 'adoptive' : 'birth');
      if (next() < 0.05) {
        const other = pick(people.filter((item) => item.born < child.born - 16 && item.id !== parent.id && item.id !== partner?.id));
        if (other) b.child(child.id, [other.id], pick<ParentKind>(['step', 'foster', 'birth']));
      }
      born += next() < 0.05 ? 0 : 1 + Math.floor(next() * 4);
    }
    // Some partners bring their own parents and siblings.
    if (partner && !old.length && next() < 0.3 && people.length < size - 3) {
      const father = add(partner.born - 28);
      const mother = add(partner.born - 25);
      b.union(father.id, mother.id);
      b.child(partner.id, [father.id, mother.id]);
      const sibling = add(partner.born + (next() < 0.5 ? -3 : 3));
      b.child(sibling.id, [father.id, mother.id]);
    }
  }
  return b.family;
}
