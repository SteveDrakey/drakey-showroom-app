import { areaOf } from './areas';
import type { Item } from './catalog';
import { tally } from './search';

/** No name: no heading. */
export type Group = { name: string; items: Item[] };

/** Featured leaves them in the order they come. */
export const FEATURED = 'Featured', TALLEST = 'Tallest Building', NEWEST = 'Newest First';
export const SORTS: Record<string, ((a: Item, b: Item) => number) | null> = {
  [FEATURED]: null,
  // how many people have hearted it on Etsy
  'Most Popular': (a, b) => b.favourites - a.favourites,
  [NEWEST]: (a, b) => (b.created ?? 0) - (a.created ?? 0),
  'Lowest Price': (a, b) => (a.from ?? Infinity) - (b.from ?? Infinity),
  [TALLEST]: (a, b) => (b.realHeight ?? 0) - (a.realHeight ?? 0),
  Name: (a, b) => a.name.localeCompare(b.name),
};
export const sorted = (items: Item[], sort: string) => { const by = SORTS[sort]; return by ? [...items].sort(by) : items; };

// "the Bronx, New York" is in New York
export const cityOf = (i: Item) => i.place?.city?.replace(/^.+, /, '');

/** One from each city in turn, the cities with the most first, or the top would all be New York. The ones with no price yet come last in theirs. shown: ones they've just seen, which wait a turn. */
export function mixed(items: Item[], shown = new Set<Item>()) {
  const size = new Map(tally(items, cityOf)), seen = new Map<string, number>(), turn = new Map<Item, number>();
  const late = (i: Item) => Number(!i.from) * 2 + Number(shown.has(i));
  for (const i of [...items].sort((a, b) => late(a) - late(b))) { const c = cityOf(i) ?? '', n = seen.get(c) ?? 0; turn.set(i, n + Number(shown.has(i))); seen.set(c, n + 1); }
  const most = (i: Item) => size.get(cityOf(i) ?? '') ?? 0;
  return [...items].sort((a, b) => turn.get(a)! - turn.get(b)! || most(b) - most(a));
}

/** One from each city or place, the ones with the most first. shown: ones they'll see somewhere else, so another from that city if there is one. */
export function oneEach(items: Item[], shown: Item[]) {
  const got = new Map<string, Item>();
  for (const i of mixed(items.filter(i => i.category !== 'Christmas'), new Set(shown))) { const c = cityOf(i); if (c && !got.has(c)) got.set(c, i); }
  return [...got.values()];
}

export const WAYS = ['Area', 'Type', 'Building Height'] as const;
export type Way = (typeof WAYS)[number];

/** The page a heading opens. inside: the headings they've gone into since, one in another. sort: the order they had it in. */
export const listOf = (by: string, of: string, inside: [Way, string][] = [], sort = FEATURED) =>
  ({ pathname: '/list' as const, params: { by, of, ...(inside.length > 0 && { inside: JSON.stringify(inside) }), ...(sort !== FEATURED && { sort }) } });
const REST = 'Everything Else', OTHER = 'Other Places', FEW = 2;   // a city needs this many for a heading of its own

/** Under headings, most first. Area is the parts of the world, or the cities if they're all in one part. */
export function groupBy(way: Way, items: Item[], metres: (m: number) => string, sort = FEATURED): Group[] {
  const most = new Map(tally(items, cityOf)), world = new Set(items.map(areaOf).filter(Boolean)).size > 1;
  const tall = ['Megatall, ' + metres(600) + ' and Up', `Supertall, ${metres(300)} and Up`, `Under ${metres(300)}`];
  const of = (i: Item) => way === 'Type' ? i.category
    : way === 'Area' ? (!i.place ? REST : world ? areaOf(i) ?? OTHER : most.get(cityOf(i) ?? '')! >= FEW ? cityOf(i)! : OTHER)
    : !i.realHeight || i.model.mount ? REST : tall[i.realHeight >= 600 ? 0 : i.realHeight >= 300 ? 1 : 2];
  const last = (k: string) => (k === REST ? 2 : k === OTHER ? 1 : 0), names = tally(items, of).map(([k]) => k);
  const all = SORTS[sort] ? items : mixed(items);
  return (way === 'Building Height' ? [...tall, REST].filter(k => names.includes(k)) : names.sort((a, b) => last(a) - last(b))).map(name => ({ name, items: all.filter(i => of(i) === name) }));
}
