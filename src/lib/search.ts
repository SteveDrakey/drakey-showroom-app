import type { Item } from './catalog';

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '').toLowerCase();
const ALSO: Record<string, string> = { 'United States': 'usa us america', 'United Kingdom': 'uk britain england', England: 'uk britain', Scotland: 'uk britain', 'Northern Ireland': 'uk', 'United Arab Emirates': 'uae' };
const words = (i: Item) => plain([i.name, i.category, i.place?.city, i.place?.country, ALSO[i.place?.country ?? ''], ...(i.variants ?? []).map(v => v.label), ...i.tags].join(' '));

export function search(items: Item[], query: string) {
  const q = plain(query).split(/\s+/).filter(Boolean);
  return items.filter(i => { const w = words(i); return q.every(x => w.includes(x)); });
}

/** The values of one field and how many models have each, most first. */
export function tally(items: Item[], of: (i: Item) => string | null | undefined) {
  const n = new Map<string, number>();
  for (const i of items) { const k = of(i); if (k) n.set(k, (n.get(k) ?? 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
