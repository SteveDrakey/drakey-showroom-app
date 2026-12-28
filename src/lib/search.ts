import { areaOf } from './areas';
import type { Item } from './catalog';

// one spelling for both sides of the Atlantic
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '').toLowerCase().replace(/centre/g, 'center').replace(/theatre/g, 'theater');
const split = (s: string) => plain(s).split(/[^a-z0-9:]+/).filter(Boolean);
const ALSO: Record<string, string> = { 'United States': 'usa us america', 'United Kingdom': 'uk britain england', England: 'uk britain', Scotland: 'uk britain', 'Northern Ireland': 'uk', 'United Arab Emirates': 'uae' };
const words = (i: Item) => split([i.name, i.category, i.place?.city, i.place?.country, ALSO[i.place?.country ?? ''], areaOf(i), i.model.glows && 'light lit led', ...(i.variants ?? []).map(v => v.label), ...i.tags].filter(Boolean).join(' '));
// words that say nothing about which one
const SMALL = new Set(['the', 'of', 'in', 'a', 'an', 'and', 'up', 'for', 'model', 'models']);
const single = (w: string) => (w.length > 4 ? w.replace(/(ch|sh|x|ss)es$/, '$1').replace(/([^s])s$/, '$1') : w);

/** One letter wrong, missing or too many: gerkin, kalifa. */
function nearly(a: string, b: string) {
  if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let n = 0; while (n < a.length && a[n] === b[n]) n++;
  return a.slice(n + 1) === b.slice(n + 1) || a.slice(n) === b.slice(n + 1) || a.slice(n + 1) === b.slice(n);
}

/** All of them for no words. Else the ones with every word: words that start that way, then any that have it in them, then ones spelt nearly like it. */
export function search(items: Item[], query: string) {
  const all = split(query), said = all.filter(w => !SMALL.has(w)), q = (said.length ? said : all).map(single);
  if (!q.length) return query.trim() ? [] : items;   // nothing asked for yet: all of them, for a list that's there before anyone types
  const has = items.map(i => ({ i, w: words(i) }));
  for (const same of [(w: string, x: string) => w.startsWith(x), (w: string, x: string) => w.includes(x), nearly]) {
    const found = has.filter(({ w }) => q.every(x => w.some(y => y.startsWith(x) || same(y, x))));
    if (found.length) return found.map(f => f.i);
  }
  return [];
}

/** The values of one field and how many models have each, most first. */
export function tally<T>(items: T[], of: (i: T) => string | null | undefined) {
  const n = new Map<string, number>();
  for (const i of items) { const k = of(i); if (k) n.set(k, (n.get(k) ?? 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
