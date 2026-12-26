// Draws a family as a river, by rules:
//
//  1. Time runs down. A stream starts at a birth and ends at a death.
//  2. Partners' streams run together where their first child is born. A child
//     leaves from the bank, so nothing lies between a child and a parent.
//  3. On each bank, later branches nest inside earlier ones. That gives every
//     stream 1 fixed place from left to right, and streams never cross.
//  4. What can't be reached without crossing (parents on the far side, a third
//     marriage, cousins who marry) becomes a thin line with a written reason.
//  5. The water is then smoothed inside that order and bent into meanders by a
//     field that never folds over, so the order survives.

import { currentYear, descendantsOf, firstName, fullName, indexFamily, partnerIn, placeInYear, regionOf, yearFrom, eventsOf, type Index } from './family';
import type { Family, ParentKind } from './types';

export type Reason = 'far-parents' | 'related-partners' | 'another-partner' | 'other-parents';

export type Band = {
  /** A person's ID, or "dry:…" for an unknown parent. */
  id: string;
  dry: boolean;
  /** Who an unknown parent belongs to. */
  dryFor?: { childId: string; parentId: string };
  /** Years this stream covers on the map. */
  from: number;
  to: number;
  /** It started earlier than there was room to draw. */
  cut: boolean;
  /** Birth or death was worked out from relatives. */
  guessedFrom: boolean;
  guessedTo: boolean;
  living: boolean;
  /** Middle and width at each step of time, starting at `first`. */
  first: number;
  x: number[];
  w: number[];
  /** Color changes: the region from a year on. */
  regions: { year: number; region: string }[];
};

/** A thin line between streams that couldn't be neighbors. */
export type Link = {
  id: string;
  from: string;
  to: string;
  fromYear: number;
  toYear: number;
  kind: 'parent' | 'partner';
  parentKind?: ParentKind;
  reason: Reason;
  text: string;
};

export type River = {
  bands: Band[];
  /** Left to right. */
  order: string[];
  byId: Map<string, Band>;
  links: Link[];
  /** How a child's stream leaves its parents: a canal for adoption. */
  entries: Map<string, { parents: string[]; kind: ParentKind }>;
  joins: { a: string; b: string; year: number; until: number }[];
  minYear: number;
  maxYear: number;
  now: number;
  left: number;
  right: number;
  /** What the colors stand for. */
  colorBy: 'place' | 'surname';
  /** Map units per year. */
  yearHeight: number;
  step: number;
};

export const YEAR_HEIGHT = 12;
const GAP = 9;
const BASE = 15;

type Life = { from: number; to: number; guessedFrom: boolean; guessedTo: boolean; living: boolean };
type Hearth = { id: string; partners: string[]; dry: string; kids: string[]; year: number; end: number; union: boolean };

/** Best years for everyone, filling gaps from relatives. */
function estimateLives(index: Index, now: number): Map<string, Life> {
  const born = new Map<string, number>();
  const people = [...index.people.keys()];
  for (const id of people) {
    const year = yearFrom(eventsOf(index, id, 'birth')[0]?.date ?? '');
    if (year !== null) born.set(id, year);
  }
  const known = new Set(born.keys());
  const guess = (id: string): number | null => {
    const from: number[] = [];
    const kids = (index.childrenOf.get(id) ?? []).map((link) => born.get(link.childId)).filter((year) => year !== undefined);
    if (kids.length) from.push(Math.min(...kids) - 27);
    const parents = (index.parentsOf.get(id) ?? []).map((link) => born.get(link.parentId)).filter((year) => year !== undefined);
    if (parents.length) from.push(Math.max(...parents) + 28);
    if (!from.length) {
      for (const union of index.unionsOf.get(id) ?? []) {
        const other = born.get(partnerIn(union, id));
        if (other !== undefined) from.push(other + 1);
        const start = yearFrom(union.start);
        if (start !== null) from.push(start - 25);
      }
      for (const link of index.parentsOf.get(id) ?? []) {
        for (const other of index.childrenOf.get(link.parentId) ?? []) {
          const year = other.childId === id ? undefined : born.get(other.childId);
          if (year !== undefined) from.push(year + 2);
        }
      }
    }
    if (!from.length) {
      for (const event of index.eventsOf.get(id) ?? []) {
        const year = yearFrom(event.date);
        if (year !== null) from.push(year - (event.kind === 'death' ? 60 : 25));
      }
    }
    return from.length ? from.reduce((a, b) => a + b, 0) / from.length : null;
  };
  for (let round = 0; round < 12; round += 1) {
    let moved = false;
    for (const id of people) {
      if (born.has(id)) continue;
      const year = guess(id);
      if (year !== null) {
        born.set(id, year);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const lives = new Map<string, Life>();
  for (const id of people) {
    const from = Math.min(born.get(id) ?? now - 60, now - 0.5);
    const death = eventsOf(index, id, 'death')[0];
    const year = yearFrom(death?.date ?? '');
    const living = !death && now - from < 110;
    let to = year ?? (living ? now : Math.min(now, from + 72));
    to = Math.min(now, Math.max(to, from + 1.2));
    lives.set(id, { from, to, guessedFrom: !known.has(id), guessedTo: year === null && !living, living });
  }
  // A child has to start inside a parent's stream, whatever the records say.
  for (let round = 0; round < 40; round += 1) {
    let moved = false;
    for (const link of index.family.parent) {
      const parent = lives.get(link.parentId);
      const child = lives.get(link.childId);
      if (!parent || !child || link.kind === 'step' || link.kind === 'foster') continue;
      if (child.from < Math.min(now - 1.5, parent.from + 8)) {
        child.from = Math.min(now - 1.5, parent.from + 8);
        child.to = Math.max(child.to, child.from + 1.2);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return lives;
}

const MAIN_KINDS: ParentKind[] = ['birth', 'adoptive', 'unknown', 'foster', 'step'];

/** The parents a child's stream leaves from. The rest are drawn as lines. */
function mainParents(index: Index, childId: string): { ids: string[]; kind: ParentKind } | null {
  const links = index.parentsOf.get(childId) ?? [];
  for (const kind of MAIN_KINDS) {
    const ids = [...new Set(links.filter((link) => link.kind === kind).map((link) => link.parentId))];
    // A parent of unsure kind (or a hidden living one) stands beside a lone birth parent.
    if (kind === 'birth' && ids.length === 1) ids.push(...links.filter((link) => link.kind === 'unknown' && !ids.includes(link.parentId)).map((link) => link.parentId));
    if (ids.length) return { ids: ids.slice(0, 2), kind };
  }
  return null;
}

export type LayoutOptions = {
  now?: number;
  /** Show dashed beds for parents nobody has named. */
  dryBeds?: boolean;
};

export function layoutRiver(family: Family, options: LayoutOptions = {}): River {
  const index = indexFamily(family);
  const now = options.now ?? currentYear();
  const lives = estimateLives(index, now);
  const people = family.person.map((person) => person.id);

  // Hearths: partners with the children who leave from between them.
  const hearths = new Map<string, Hearth>();
  const entries: River['entries'] = new Map();
  const childHearth = new Map<string, string>();
  const hearthsOf = new Map<string, string[]>();
  const makeHearth = (partners: string[], union: boolean): Hearth => {
    const id = [...partners].sort().join('+');
    let hearth = hearths.get(id);
    if (!hearth) {
      hearth = { id, partners, dry: '', kids: [], year: Infinity, end: Infinity, union: false };
      hearths.set(id, hearth);
      for (const partner of partners) hearthsOf.set(partner, [...(hearthsOf.get(partner) ?? []), id]);
    }
    hearth.union ||= union;
    return hearth;
  };
  for (const union of family.union) {
    const partners = [union.a, union.b].filter((id) => index.people.has(id));
    if (new Set(partners).size !== 2) continue;
    const hearth = makeHearth(partners, true);
    const start = yearFrom(union.start);
    if (start !== null) hearth.year = Math.min(hearth.year, start);
    const end = yearFrom(union.end);
    if (end !== null) hearth.end = Math.min(hearth.end, end);
  }
  for (const id of people) {
    const main = mainParents(index, id);
    if (!main) continue;
    // Half-siblings by a lone parent share a bed only when nobody is missing.
    const hearth = makeHearth(main.ids, false);
    hearth.kids.push(id);
    childHearth.set(id, hearth.id);
    entries.set(id, { parents: main.ids, kind: main.kind });
    if (options.dryBeds !== false && main.ids.length === 1 && (main.kind === 'birth' || main.kind === 'unknown')) hearth.dry = `dry:${main.ids[0]}`;
  }
  for (const hearth of hearths.values()) {
    hearth.kids.sort((a, b) => lives.get(a)!.from - lives.get(b)!.from || (a < b ? -1 : 1));
    const latestStart = Math.max(...hearth.partners.map((id) => lives.get(id)!.from));
    const firstDeath = Math.min(...hearth.partners.map((id) => lives.get(id)!.to));
    const firstChild = hearth.kids.length ? lives.get(hearth.kids[0]!)!.from - 1 : Infinity;
    let year = Math.min(hearth.year, firstChild);
    if (year === Infinity) year = latestStart + 25;
    hearth.year = Math.max(latestStart + 4, Math.min(year, Math.max(latestStart + 4, firstDeath - 0.5)));
    if (firstChild < hearth.year) hearth.year = Math.max(latestStart + 1, firstChild);
    // Streams must last until the children who leave them.
    for (const id of hearth.partners) {
      const life = lives.get(id)!;
      life.to = Math.max(life.to, Math.min(now, hearth.year + 1));
      const last = hearth.kids[hearth.kids.length - 1];
      if (last) life.to = Math.max(life.to, Math.min(now, lives.get(last)!.from + 1));
    }
  }

  const counts = new Map(people.map((id) => [id, descendantsOf(index, id).size]));

  // One connected part of the family at a time, biggest first.
  const component = new Map<string, number>();
  const groups: string[][] = [];
  const neighbors = (id: string) => {
    const near: string[] = [];
    for (const key of hearthsOf.get(id) ?? []) near.push(...hearths.get(key)!.partners, ...hearths.get(key)!.kids);
    const own = childHearth.get(id);
    if (own) near.push(...hearths.get(own)!.partners);
    return near;
  };
  for (const id of people) {
    if (component.has(id)) continue;
    const group: string[] = [];
    const queue = [id];
    component.set(id, groups.length);
    while (queue.length) {
      const at = queue.pop()!;
      group.push(at);
      for (const next of neighbors(at)) {
        if (component.has(next)) continue;
        component.set(next, groups.length);
        queue.push(next);
      }
    }
    groups.push(group);
  }
  groups.sort((a, b) => b.length - a.length);

  let order: string[] = [];
  const links: Link[] = [];
  const starts = new Map<string, number>();
  const dryBands = new Map<string, { parentId: string; childId: string; year: number; until: number }>();
  const joins: River['joins'] = [];
  for (const group of groups) {
    const result = arrange(group);
    const left = order.length > 0 && result.order.length < 3 ? false : order.length % 2 === 1;
    order = left ? [...result.order, ...order] : [...order, ...result.order];
    links.push(...result.links);
    joins.push(...result.joins);
    for (const [id, year] of result.starts) starts.set(id, year);
    for (const [id, bed] of result.dry) dryBands.set(id, bed);
  }

  /** Places 1 connected group, trying each possible top of the river. */
  function arrange(group: string[]) {
    const tops = group.filter((id) => !childHearth.has(id)).sort((a, b) => counts.get(b)! - counts.get(a)! || (a < b ? -1 : 1));
    const roots = (tops.length ? tops : group).slice(0, group.length > 400 ? 8 : 24);
    let best: ReturnType<typeof attempt> | null = null;
    for (const root of roots) {
      const result = attempt(group, root);
      // Fewer lines first, then fewer streams that start late.
      if (!best || result.links.length < best.links.length || (result.links.length === best.links.length && result.cuts < best.cuts - 2)) best = result;
      if (best.links.length === 0) break;
    }
    return best!;
  }

  function attempt(group: string[], root: string) {
    const placed = new Set<string>();
    const used = new Set<string>();
    const starts = new Map<string, number>();
    const dry = new Map<string, { parentId: string; childId: string; year: number; until: number }>();
    const joins: River['joins'] = [];
    const found: Link[] = [];
    let cuts = 0;
    type Side = 'L' | 'R';
    /** The earliest year anything may start on each side. Null is closed. */
    type Room = { L: number | null; R: number | null };
    type Branch = { year: number; make: (ceiling: number) => string[] };

    const start = (id: string, ceiling: number) => {
      const from = lives.get(id)!.from;
      const year = Math.max(from, ceiling);
      if (year > from + 0.5) cuts += 1;
      starts.set(id, year);
      placed.add(id);
    };

    /** The first year of everything that hangs above someone's parents. */
    const topOf = (id: string): number => {
      const seen = new Set([id]);
      const queue = [...hearths.get(childHearth.get(id)!)!.partners];
      let top = Infinity;
      while (queue.length) {
        const at = queue.pop()!;
        if (seen.has(at) || placed.has(at)) continue;
        seen.add(at);
        top = Math.min(top, lives.get(at)!.from);
        const own = childHearth.get(at);
        if (own) queue.push(...hearths.get(own)!.partners);
      }
      return top;
    };
    const parentsFree = (id: string) => {
      const own = childHearth.get(id);
      return own !== undefined && !used.has(own) && hearths.get(own)!.partners.every((parent) => !placed.has(parent));
    };
    /** Whether a partner of this child brings parents who need open sky. */
    const needsSky = (id: string) =>
      (hearthsOf.get(id) ?? []).some((key) => !used.has(key) && hearths.get(key)!.partners.some((other) => other !== id && !placed.has(other) && parentsFree(other)));
    const load = (id: string) => counts.get(id)! + 1;

    /** Splits children between 2 banks so that the ones who need sky get it. */
    const splitKids = (kids: string[], room: { L: number; R: number }, fixed?: { side: Side; before: number }) => {
      const sides: Record<Side, string[]> = { L: [], R: [] };
      const forced = new Map<string, Side>();
      if (fixed) for (const kid of kids) if (lives.get(kid)!.from <= fixed.before) forced.set(kid, fixed.side);
      const seekers = kids.filter(needsSky).sort((a, b) => load(b) - load(a));
      const open = (['L', 'R'] as Side[]).filter((side) => {
        const top = seekers.length ? Math.min(...seekers.map((kid) => lives.get(kid)!.from)) - 40 : 0;
        return room[side] < top;
      });
      const claim = (kid: string, side: Side) => {
        // Everyone older has to use the other bank.
        const other: Side = side === 'L' ? 'R' : 'L';
        const older = kids.slice(0, kids.indexOf(kid));
        if (forced.get(kid) === other || older.some((id) => forced.get(id) === side)) return false;
        forced.set(kid, side);
        for (const id of older) forced.set(id, other);
        return true;
      };
      for (const kid of seekers) {
        const side = open.find((item) => claim(kid, item));
        if (side) open.splice(open.indexOf(side), 1);
        if (!open.length) break;
      }
      let left = 0;
      let right = 0;
      for (const kid of kids) {
        const side = forced.get(kid) ?? (left <= right ? 'L' : 'R');
        sides[side].push(kid);
        if (side === 'L') left += load(kid);
        else right += load(kid);
      }
      return sides;
    };

    const stack = (branches: Branch[], side: Side, ceiling: number): string[] => {
      const sorted = [...branches].sort((a, b) => a.year - b.year);
      const parts: string[][] = [];
      let above = ceiling;
      for (const branch of sorted) {
        parts.push(branch.make(above));
        above = Math.max(above, branch.year);
      }
      return (side === 'L' ? parts : parts.reverse()).flat();
    };

    const kidBranch = (kid: string, side: Side): Branch => ({
      year: lives.get(kid)!.from,
      make: (ceiling) => {
        if (placed.has(kid)) return [];
        const born = lives.get(kid)!.from;
        start(kid, born);
        return build(kid, side === 'L' ? { L: ceiling, R: born } : { L: born, R: ceiling }, side);
      }
    });

    /** A placed stream with everything on its open banks. */
    function build(id: string, room: Room, out: Side, extra: Record<Side, Branch[]> = { L: [], R: [] }, extraKids?: { hearth: Hearth; skip: string; side: Side }): string[] {
      const banks: Record<Side, Branch[]> = { L: [...extra.L], R: [...extra.R] };
      const other: Side = out === 'L' ? 'R' : 'L';
      // Parents of someone who married in, when there's open sky above.
      if (parentsFree(id)) {
        const side = room[out] !== null ? out : other;
        const ceiling = room[side];
        const above = childHearth.get(id)!;
        if (ceiling !== null && ceiling < topOf(id) - 0.5 && !banks[side].some((branch) => branch.year < lives.get(id)!.from)) {
          used.add(above);
          banks[side].push({ year: lives.get(id)!.from, make: (limit) => trunkAbove(id, hearths.get(above)!, side, limit) });
        }
      }
      const own = (hearthsOf.get(id) ?? [])
        .map((key) => hearths.get(key)!)
        .filter((hearth) => !used.has(hearth.id))
        .sort((a, b) => a.year - b.year || (a.id < b.id ? -1 : 1));
      own.forEach((hearth) => used.add(hearth.id));
      const both = room.L !== null && room.R !== null;
      let turn = 0;
      for (const hearth of own) {
        const mate = hearth.partners.find((partner) => partner !== id) ?? '';
        const main = extraKids?.hearth.id === hearth.id ? extraKids : undefined;
        const side: Side = main ? main.side : !both ? (room.L !== null ? 'L' : 'R') : turn % 2 === 0 ? out : other;
        turn += 1;
        const kids = hearth.kids.filter((kid) => kid !== main?.skip && !placed.has(kid));
        const mateHere = mate && !placed.has(mate);
        if (mate && !mateHere) {
          found.push(partnerLink(id, mate, hearth));
        }
        const alone = !mateHere && !hearth.dry;
        const inner: Side = side === 'L' ? 'R' : 'L';
        const ceilings = { L: Math.max(room.L ?? Infinity, side === 'L' ? hearth.year : -Infinity), R: Math.max(room.R ?? Infinity, side === 'R' ? hearth.year : -Infinity) };
        const roomy = { L: room.L ?? Infinity, R: room.R ?? Infinity };
        const split =
          main ? splitKids(kids, roomy, { side: main.side, before: lives.get(main.skip)!.from })
          : own.length > 1 || !both ? ({ [side]: kids, [inner]: [] } as Record<Side, string[]>)
          : splitKids(kids, mateHere ? roomy : ceilings);
        for (const kid of split[inner]) banks[inner].push(kidBranch(kid, inner));
        if (alone) {
          for (const kid of split[side]) banks[side].push(kidBranch(kid, side));
          continue;
        }
        banks[side].push({
          year: hearth.year,
          make: (ceiling) => {
            if (mateHere && !placed.has(mate)) {
              // Room to open the banks gently, but well before the 2 streams meet.
              start(mate, ceiling + Math.max(1.6, Math.min(6, (hearth.year - ceiling) / 3)));
              joins.push({ a: side === 'L' ? mate : id, b: side === 'L' ? id : mate, year: hearth.year, until: hearth.end });
              const mateRoom: Room = side === 'L' ? { L: ceiling, R: null } : { L: null, R: ceiling };
              const branches: Record<Side, Branch[]> = { L: [], R: [] };
              branches[side] = split[side].map((kid) => kidBranch(kid, side));
              return build(mate, mateRoom, side, branches);
            }
            if (!hearth.dry) return stack(split[side].map((kid) => kidBranch(kid, side)), side, ceiling);
            const bed = hearth.dry;
            const firstKid = hearth.kids[0]!;
            const from = Math.max(ceiling, hearth.year - 7);
            dry.set(bed, { parentId: id, childId: firstKid, year: from, until: Math.min(lives.get(hearth.kids[hearth.kids.length - 1]!)!.from, lives.get(id)!.to) });
            joins.push({ a: side === 'L' ? bed : id, b: side === 'L' ? id : bed, year: hearth.year, until: Infinity });
            const beside = stack(split[side].map((kid) => kidBranch(kid, side)), side, Math.max(ceiling, hearth.year));
            return side === 'L' ? [...beside, bed] : [bed, ...beside];
          }
        });
      }
      const left = room.L === null ? [] : stack(banks.L, 'L', room.L);
      const right = room.R === null ? [] : stack(banks.R, 'R', room.R);
      return [...left, id, ...right];
    }

    /** The parents of someone who married in, on the far side from the partner. */
    function trunkAbove(child: string, hearth: Hearth, side: Side, ceiling: number): string[] {
      const facing: Side = side === 'L' ? 'R' : 'L';
      const born = lives.get(child)!.from;
      // The parent with known parents of their own goes to the outside.
      const [near] = [...hearth.partners].sort((a, b) => Number(parentsFree(a)) - Number(parentsFree(b)) || counts.get(a)! - counts.get(b)! || (a < b ? -1 : 1));
      used.delete(hearth.id);
      start(near!, ceiling);
      const room: Room = side === 'L' ? { L: ceiling, R: born } : { L: born, R: ceiling };
      const result = build(near!, room, side, undefined, { hearth, skip: child, side });
      void facing;
      return result;
    }

    function partnerLink(a: string, b: string, hearth: Hearth): Link {
      const related = component.get(a) === component.get(b);
      return {
        id: `partner:${hearth.id}`,
        from: b,
        to: a,
        fromYear: hearth.year,
        toYear: hearth.year,
        kind: 'partner',
        reason: related ? 'related-partners' : 'another-partner',
        text: `${firstName(index.people.get(a))} and ${firstName(index.people.get(b))} already had places on the river, so a thin line joins them.`
      };
    }

    let list: string[] = [];
    const anchor = (id: string) => {
      start(id, -Infinity);
      return build(id, { L: -Infinity, R: -Infinity }, 'L');
    };
    list = anchor(root);
    // Whoever couldn't be reached: their own river beside this one.
    for (;;) {
      const rest = group.filter((id) => !placed.has(id));
      if (!rest.length) break;
      const top = rest.filter((id) => !childHearth.has(id) || hearths.get(childHearth.get(id)!)!.partners.some((parent) => placed.has(parent)));
      const next = (top.length ? top : rest).sort((a, b) => counts.get(b)! - counts.get(a)! || (a < b ? -1 : 1))[0]!;
      // Stand on the side nearest to the relative it belongs with.
      const relative = [...descendantsOf(index, next)].find((id) => placed.has(id)) ?? neighbors(next).find((id) => placed.has(id));
      const block = anchor(next);
      const at = relative ? list.indexOf(relative) : list.length;
      list = at < list.length / 2 ? [...block, ...list] : [...list, ...block];
    }
    // Children placed beside a partner whose own parents are elsewhere.
    const place = new Map(list.map((id, i) => [id, i]));
    const attached = new Set<string>();
    for (const join of joins) {
      attached.add(`${join.a}|${join.b}`);
      attached.add(`${join.b}|${join.a}`);
    }
    for (const id of group) {
      const own = childHearth.get(id);
      if (!own) continue;
      const hearth = hearths.get(own)!;
      const touches = entryBank(id, hearth, place, starts);
      if (touches) continue;
      const parent = nearest(hearth.partners, id, place);
      found.push({
        id: `parent:${id}`,
        from: parent,
        to: id,
        fromYear: lives.get(id)!.from,
        toYear: starts.get(id)!,
        kind: 'parent',
        parentKind: entries.get(id)!.kind,
        reason: 'far-parents',
        text: `${firstName(index.people.get(id))}'s parents have their own river on this map. Other streams run between them, so a thin line crosses to ${firstName(index.people.get(id))}.`
      });
    }
    return { order: list, starts, dry, joins, links: found, cuts };

    /** True when nothing else runs between the child and a parent at birth. */
    function entryBank(id: string, hearth: Hearth, place: Map<string, number>, starts: Map<string, number>): boolean {
      const born = starts.get(id)!;
      if (Math.abs(born - lives.get(id)!.from) > 0.6) return false;
      const at = place.get(id)!;
      return hearth.partners.some((parent) => {
        const target = place.get(parent)!;
        const [low, high] = at < target ? [at, target] : [target, at];
        for (let i = low + 1; i < high; i += 1) {
          const between = list[i]!;
          if (hearth.partners.includes(between) || between === hearth.dry || hearth.kids.includes(between)) continue;
          const from = starts.get(between) ?? dry.get(between)?.year ?? Infinity;
          const to = lives.get(between)?.to ?? from + 8;
          if (from <= born && to >= born) return false;
        }
        return true;
      });
    }
  }

  function nearest(ids: string[], id: string, place: Map<string, number>): string {
    const at = place.get(id) ?? 0;
    return [...ids].sort((a, b) => Math.abs((place.get(a) ?? 0) - at) - Math.abs((place.get(b) ?? 0) - at))[0]!;
  }

  // Parents of other kinds: thin lines, never a second stream.
  for (const id of people) {
    const main = new Set(entries.get(id)?.parents);
    const seen = new Set<string>();
    for (const link of index.parentsOf.get(id) ?? []) {
      if (main.has(link.parentId) || seen.has(link.parentId)) continue;
      seen.add(link.parentId);
      // A step-parent who is already beside the parent needs no line.
      const beside = joins.some((join) => (join.a === link.parentId && main.has(join.b)) || (join.b === link.parentId && main.has(join.a)));
      if (beside && link.kind === 'step') continue;
      const parentLife = lives.get(link.parentId)!;
      const childStart = starts.get(id)!;
      const year = Math.min(Math.max(childStart + 1, parentLife.from + 1), parentLife.to, lives.get(id)!.to);
      const word = link.kind === 'birth' ? 'birth parent' : link.kind === 'unknown' ? 'parent' : `${link.kind} parent`;
      links.push({
        id: `other:${link.id}`,
        from: link.parentId,
        to: id,
        fromYear: year,
        toYear: Math.max(childStart, year),
        kind: 'parent',
        parentKind: link.kind,
        reason: 'other-parents',
        text: `${fullName(index.people.get(link.parentId))} is also ${firstName(index.people.get(id))}'s ${word}. A thin line shows it.`
      });
    }
  }

  // Bands in time steps.
  const step = people.length > 500 ? 2 : 1;
  const bandList: Band[] = [];
  for (const id of order) {
    const bed = dryBands.get(id);
    if (bed) {
      bandList.push({ id, dry: true, dryFor: { childId: bed.childId, parentId: bed.parentId }, from: bed.year, to: bed.until + 2, cut: false, guessedFrom: true, guessedTo: true, living: false, first: 0, x: [], w: [], regions: [] });
      continue;
    }
    const life = lives.get(id)!;
    const from = starts.get(id)!;
    bandList.push({ id, dry: false, from, to: Math.max(life.to, from + 1), cut: from > life.from + 0.6, guessedFrom: life.guessedFrom, guessedTo: life.guessedTo, living: life.living, first: 0, x: [], w: [], regions: regionsFor(index, id, from, life.to) });
  }
  const minYear = bandList.length ? Math.floor(Math.min(...bandList.map((band) => band.from)) / 5) * 5 - 2 : Math.floor(now) - 60;
  const maxYear = now;
  const colorBy = colorsBySurname(bandList, index) ? 'surname' : 'place';
  const river: River = { colorBy, bands: bandList, order, byId: new Map(bandList.map((band) => [band.id, band])), links, entries, joins, minYear, maxYear, now, left: 0, right: 0, yearHeight: YEAR_HEIGHT, step };
  shape(river, hearths, counts, lives);
  return river;
}

/** Colors mean places. A new family has none yet, so surnames stand in until it does. */
export function colorsBySurname(bands: Band[], index: Index): boolean {
  const people = bands.filter((band) => !band.dry);
  const placed = people.filter((band) => band.regions.some((item) => item.region)).length;
  if (placed >= people.length * 0.4) return false;
  for (const band of people) {
    const person = index.people.get(band.id);
    band.regions = [{ year: band.from, region: person?.birthSurname || person?.surname || '' }];
  }
  return people.length > 0;
}

function regionsFor(index: Index, id: string, from: number, to: number): Band['regions'] {
  const list: Band['regions'] = [];
  const years = new Set([Math.floor(from)]);
  for (const event of index.eventsOf.get(id) ?? []) {
    const year = yearFrom(event.date);
    if (event.placeId && year !== null && year > from && year < to) years.add(Math.floor(year));
  }
  for (const year of [...years].sort((a, b) => a - b)) {
    const region = regionOf(placeInYear(index, id, year));
    if (list[list.length - 1]?.region !== region) list.push({ year: Math.max(year, from), region });
  }
  return list;
}

/** Stream width for a number of descendants still to come. Never shrinks as they grow. */
export function widthFor(descendants: number, most: number): number {
  if (descendants <= 0) return BASE;
  const scale = Math.max(40, most);
  return BASE + 44 * Math.pow(descendants / scale, 0.7);
}

function shape(river: River, hearths: Map<string, Hearth>, counts: Map<string, number>, lives: Map<string, Life>) {
  const { bands, step } = river;
  if (!bands.length) return;
  const slices = Math.ceil((river.maxYear - river.minYear) / step) + 1;
  const most = Math.max(...counts.values(), 1);
  const position = new Map(bands.map((band, i) => [band.id, i]));
  const kidsOf = new Map<string, { year: number; load: number }[]>();
  for (const hearth of hearths.values()) {
    for (const parent of hearth.partners) {
      const list = kidsOf.get(parent) ?? [];
      for (const kid of hearth.kids) list.push({ year: lives.get(kid)!.from, load: counts.get(kid)! + 1 });
      kidsOf.set(parent, list);
    }
  }

  const n = bands.length;
  const first = new Int32Array(n);
  const last = new Int32Array(n);
  bands.forEach((band, i) => {
    first[i] = Math.max(0, Math.round((band.from - river.minYear) / step));
    last[i] = Math.min(slices - 1, Math.max(first[i]! + (band.dry ? 6 : 1), Math.round((band.to - river.minYear) / step)));
    band.first = first[i]!;
    const kids = kidsOf.get(band.id) ?? [];
    const total = counts.get(band.id) ?? 0;
    const raw: number[] = [];
    for (let s = first[i]!; s <= last[i]!; s += 1) {
      const year = river.minYear + s * step;
      let left = total;
      for (const kid of kids) if (kid.year <= year) left -= kid.load;
      raw.push(band.dry ? BASE : widthFor(Math.max(0, left), most));
    }
    // Ease each step in the width, so banks bend instead of jumping.
    band.w = raw.map((_, s) => {
      let sum = 0;
      let count = 0;
      for (let k = -2; k <= 2; k += 1) {
        const value = raw[Math.min(raw.length - 1, Math.max(0, s + k))]!;
        sum += value;
        count += 1;
      }
      return sum / count;
    });
  });

  // Which neighbors run as 1 river, and when.
  const joined = new Map<number, { from: number; to: number }>();
  for (const join of river.joins) {
    const a = position.get(join.a);
    const b = position.get(join.b);
    if (a === undefined || b === undefined) continue;
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    const from = Math.max(first[a]!, first[b]!, Math.round((join.year - river.minYear) / step));
    let to = Math.min(last[a]!, last[b]!, join.until === Infinity ? slices : Math.round((join.until - river.minYear) / step));
    // A later partner on the same side takes this place.
    for (let i = low + 1; i < high; i += 1) to = Math.min(to, first[i]! - 1);
    if (to >= from) joined.set(low * n + high, { from, to });
  }
  const isJoined = (a: number, b: number, s: number) => {
    const span = joined.get(a * n + b);
    return span !== undefined && s >= span.from && s <= span.to;
  };
  const joinStart = (a: number, b: number) => joined.get(a * n + b)?.from ?? -1;
  const parentOf = new Map<number, Set<number>>();
  for (const [child, entry] of river.entries) {
    const at = position.get(child);
    if (at === undefined) continue;
    const beds = entry.parents.flatMap((id) => [id, `dry:${id}`]);
    parentOf.set(at, new Set(beds.map((id) => position.get(id) ?? -1)));
  }

  // Active streams per slice, in their fixed order.
  const active: Int32Array[] = [];
  for (let s = 0; s < slices; s += 1) {
    const list: number[] = [];
    for (let i = 0; i < n; i += 1) if (first[i]! <= s && last[i]! >= s) list.push(i);
    active.push(Int32Array.from(list));
  }
  const width = (i: number, s: number) => bands[i]!.w[s - first[i]!]!;
  /** Least distance between the middles of 2 neighbors. */
  const spacing = (a: number, b: number, s: number) => {
    const half = (width(a, s) + width(b, s)) / 2;
    if (isJoined(a, b, s)) return half;
    // Close up gently before a meeting and open after a child leaves.
    let gap = GAP;
    const meet = joinStart(a, b);
    if (meet > s) gap = Math.min(gap, ((meet - s) * step) / 5 * GAP);
    if (parentOf.get(b)?.has(a)) gap = Math.min(gap, ((s - first[b]!) * step) / 4 * GAP);
    if (parentOf.get(a)?.has(b)) gap = Math.min(gap, ((s - first[a]!) * step) / 4 * GAP);
    return half + gap;
  };

  // Start from each slice packed around the middle.
  const p: Float64Array[] = bands.map((_, i) => new Float64Array(last[i]! - first[i]! + 1));
  const u: Float64Array[] = p.map((row) => new Float64Array(row.length));
  const x: Float64Array[] = p.map((row) => new Float64Array(row.length));
  const gaps = active.map((list, s) => {
    const row = new Float64Array(list.length);
    for (let k = 1; k < list.length; k += 1) row[k] = spacing(list[k - 1]!, list[k]!, s);
    return row;
  });
  // Joined pairs move as one.
  const tied = active.map((list, s) => {
    const row = new Uint8Array(list.length);
    for (let k = 1; k < list.length; k += 1) {
      const a = list[k - 1]!;
      const b = list[k]!;
      const twins = first[a] === s && first[b] === s && [...(parentOf.get(a) ?? [])].some((id) => parentOf.get(b)?.has(id));
      const born = twins || (parentOf.get(b)?.has(a) && first[b] === s) || (parentOf.get(a)?.has(b) && first[a] === s);
      row[k] = isJoined(a, b, s) || born ? 1 : 0;
    }
    return row;
  });

  const project = (s: number, target: (i: number, s: number) => number) => {
    const list = active[s]!;
    const gap = gaps[s]!;
    const tie = tied[s]!;
    // Pool neighbors that are too close; the pool sits at its average.
    const means: number[] = [];
    const sizes: number[] = [];
    const offsets = new Float64Array(list.length);
    let offset = 0;
    const starts: number[] = [];
    for (let k = 0; k < list.length; k += 1) {
      offset += gap[k]!;
      offsets[k] = offset;
      const value = target(list[k]!, s) - offset;
      if (k > 0 && tie[k]) {
        const m = means.length - 1;
        means[m] = (means[m]! * sizes[m]! + value) / (sizes[m]! + 1);
        sizes[m]! += 1;
      } else {
        means.push(value);
        sizes.push(1);
        starts.push(k);
      }
    }
    // Merge from left to right until the pools rise.
    const m: number[] = [];
    const z: number[] = [];
    const b: number[] = [];
    for (let k = 0; k < means.length; k += 1) {
      let mean = means[k]!;
      let size = sizes[k]!;
      let begin = starts[k]!;
      while (m.length && m[m.length - 1]! > mean) {
        const before = m.pop()!;
        const count = z.pop()!;
        begin = b.pop()!;
        mean = (mean * size + before * count) / (size + count);
        size += count;
      }
      m.push(mean);
      z.push(size);
      b.push(begin);
    }
    for (let k = 0; k < m.length; k += 1) {
      const end = k + 1 < b.length ? b[k + 1]! : list.length;
      for (let j = b[k]!; j < end; j += 1) {
        const i = list[j]!;
        p[i]![s - first[i]!] = m[k]! + offsets[j]!;
      }
    }
  };

  for (let s = 0; s < slices; s += 1) {
    const total = gaps[s]!.reduce((a, b) => a + b, 0);
    project(s, () => 0);
    const list = active[s]!;
    if (!list.length) continue;
    const middle = p[list[0]!]![s - first[list[0]!]!]! + total / 2;
    for (const i of list) p[i]![s - first[i]!]! -= middle;
  }

  // Smooth along time, then put the order back; repeat until both agree.
  const smooth = new Smoother(5, 60, 0.012);
  const rounds = n > 600 ? 26 : n > 250 ? 40 : 90;
  for (let round = 0; round < rounds; round += 1) {
    for (let i = 0; i < n; i += 1) smooth.solve(p[i]!, u[i]!, x[i]!);
    for (let s = 0; s < slices; s += 1) project(s, (i, slice) => x[i]![slice - first[i]!]! + u[i]![slice - first[i]!]!);
    for (let i = 0; i < n; i += 1) {
      const px = p[i]!;
      const ux = u[i]!;
      const xx = x[i]!;
      for (let k = 0; k < px.length; k += 1) ux[k]! += xx[k]! - px[k]!;
    }
  }

  // A last light blur, then the slices are put in order once more.
  const soft = p.map((row) => row.map((value, k) => (row[Math.max(0, k - 1)]! + 2 * value + row[Math.min(row.length - 1, k + 1)]!) / 4));
  for (let s = 0; s < slices; s += 1) project(s, (i, slice) => soft[i]![slice - first[i]!]!);

  let low = Infinity;
  let high = -Infinity;
  bands.forEach((band, i) => {
    band.x = Array.from(p[i]!);
    band.x.forEach((value, k) => {
      const half = band.w[k]! / 2;
      const y = (band.first + k) * step * river.yearHeight;
      low = Math.min(low, bend(value - half, y));
      high = Math.max(high, bend(value + half, y));
    });
  });
  river.left = low;
  river.right = high;
}

/** Solves for a calm line near its targets (a banded, symmetric system). */
class Smoother {
  private cache = new Map<number, { d: Float64Array; e: Float64Array; f: Float64Array }>();
  private y = new Float64Array(0);
  constructor(private stretch: number, private stiff: number, private center: number) {}
  private factor(n: number) {
    const ready = this.cache.get(n);
    if (ready) return ready;
    const a = new Float64Array(n).fill(1 + this.center);
    const b = new Float64Array(n);
    const c = new Float64Array(n);
    for (let k = 0; k + 1 < n; k += 1) {
      a[k]! += this.stretch;
      a[k + 1]! += this.stretch;
      b[k]! -= this.stretch;
    }
    for (let k = 0; k + 2 < n; k += 1) {
      a[k]! += this.stiff;
      a[k + 1]! += 4 * this.stiff;
      a[k + 2]! += this.stiff;
      b[k]! -= 2 * this.stiff;
      b[k + 1]! -= 2 * this.stiff;
      c[k]! += this.stiff;
    }
    const d = new Float64Array(n);
    const e = new Float64Array(n);
    const f = new Float64Array(n);
    for (let k = 0; k < n; k += 1) {
      d[k] = a[k]! - (k > 0 ? e[k - 1]! ** 2 * d[k - 1]! : 0) - (k > 1 ? f[k - 2]! ** 2 * d[k - 2]! : 0);
      e[k] = (b[k]! - (k > 0 ? e[k - 1]! * f[k - 1]! * d[k - 1]! : 0)) / d[k]!;
      f[k] = c[k]! / d[k]!;
    }
    const made = { d, e, f };
    this.cache.set(n, made);
    return made;
  }
  solve(p: Float64Array, u: Float64Array, out: Float64Array) {
    const n = p.length;
    const { d, e, f } = this.factor(n);
    if (this.y.length < n) this.y = new Float64Array(n);
    const y = this.y;
    for (let k = 0; k < n; k += 1) y[k] = p[k]! - u[k]! - (k > 0 ? e[k - 1]! * y[k - 1]! : 0) - (k > 1 ? f[k - 2]! * y[k - 2]! : 0);
    for (let k = n - 1; k >= 0; k -= 1) out[k] = y[k]! / d[k]! - (k + 1 < n ? e[k]! * out[k + 1]! : 0) - (k + 2 < n ? f[k]! * out[k + 2]! : 0);
  }
}

/**
 * The meanders. Every point at the same height moves by an amount that changes
 * slowly from left to right, so 2 points never swap places.
 */
export function bend(x: number, y: number): number {
  return x + 44 * Math.sin(y / 112 + x * 0.0046) + 15 * Math.sin(y / 47 - x * 0.0098 + 1.3);
}

export function yOf(river: River, year: number): number {
  return (year - river.minYear) * river.yearHeight;
}
export function yearAt(river: River, y: number): number {
  return river.minYear + y / river.yearHeight;
}
/** The middle and width of a stream in a year, after the meanders. */
export function bandAt(river: River, band: Band, year: number): { left: number; right: number; mid: number } | null {
  const at = (year - river.minYear) / river.step - band.first;
  if (at < -0.51 || at > band.x.length - 0.49) return null;
  const k = Math.max(0, Math.min(band.x.length - 1, at));
  const low = Math.floor(k);
  const high = Math.min(band.x.length - 1, low + 1);
  const t = k - low;
  const x = band.x[low]! * (1 - t) + band.x[high]! * t;
  const w = band.w[low]! * (1 - t) + band.w[high]! * t;
  const y = yOf(river, year);
  return { left: bend(x - w / 2, y), right: bend(x + w / 2, y), mid: bend(x, y) };
}
