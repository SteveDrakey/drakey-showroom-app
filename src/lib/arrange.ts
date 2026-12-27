import { areaOf } from './areas';
import type { Item } from './catalog';
import { tally } from './search';

export type Group = { name: string; items: Item[] };

/** Standard leaves them in the order they come. */
export const SORTS: Record<string, ((a: Item, b: Item) => number) | null> = {
  Standard: null,
  // how many people have hearted it on Etsy
  'Most popular': (a, b) => b.favourites - a.favourites,
  'Newest first': (a, b) => (b.created ?? 0) - (a.created ?? 0),
  'Lowest price': (a, b) => (a.from ?? Infinity) - (b.from ?? Infinity),
  'Tallest building': (a, b) => (b.realHeight ?? 0) - (a.realHeight ?? 0),
  Name: (a, b) => a.name.localeCompare(b.name),
};
export const sorted = (items: Item[], sort: string) => { const by = SORTS[sort]; return by ? [...items].sort(by) : items; };

export const WAYS = ['Area', 'Type', 'Building height'] as const;
export type Way = (typeof WAYS)[number];
const REST = 'Everything Else', OTHER = 'Other Places', FEW = 3;   // a city needs this many for a heading of its own

/** Under headings, most first. Area is the parts of the world, or the cities if they're all in one part. */
export function groupBy(way: Way, items: Item[], metres: (m: number) => string, sort = 'Standard'): Group[] {
  const cities = tally(items, i => i.place?.city), most = new Map(cities), world = new Set(items.map(areaOf).filter(Boolean)).size > 1;
  const tall = ['Megatall, ' + metres(600) + ' and Up', `Supertall, ${metres(300)} and Up`, `Under ${metres(300)}`];
  const of = (i: Item) => way === 'Type' ? i.category
    : way === 'Area' ? (!i.place ? REST : world ? areaOf(i) ?? OTHER : i.place.city && most.get(i.place.city)! >= FEW ? i.place.city : OTHER)
    : !i.realHeight || i.model.mount ? REST : tall[i.realHeight >= 600 ? 0 : i.realHeight >= 300 ? 1 : 2];
  const last = (k: string) => (k === REST ? 2 : k === OTHER ? 1 : 0), names = tally(items, of).map(([k]) => k);
  // the whole world: one from each city in turn, or the first rows would all be New York. Not if they've asked for another order
  const nth = new Map<Item, number>(), seen = new Map<string, number>();
  for (const i of items) { const c = i.place?.city ?? '', n = seen.get(c) ?? 0; nth.set(i, n); seen.set(c, n + 1); }
  const all = way === 'Area' && world && !SORTS[sort] ? [...items].sort((a, b) => nth.get(a)! - nth.get(b)! || (most.get(b.place?.city ?? '') ?? 0) - (most.get(a.place?.city ?? '') ?? 0)) : items;
  return (way === 'Building height' ? [...tall, REST].filter(k => names.includes(k)) : names.sort((a, b) => last(a) - last(b))).map(name => ({ name, items: all.filter(i => of(i) === name) }));
}
