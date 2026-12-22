// What people who bought one model also bought, best first: assets/also.json, { slug: [slugs] }.
// The counts come from our own Etsy orders (bought-together.ts in the shop's tools). Only the order they come in is kept here, not the numbers.
//   ORDERS=/path/to/bought-together.json npm run also
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const PEOPLE = 2, MOST = 8;   // one person's basket isn't "people", and it would be their business, not ours to tell
const { buyers, pairs } = JSON.parse(fs.readFileSync(process.env.ORDERS || here('../../etsy-facebook-ad-automation/data/bought-together.json'), 'utf8'));
const { items } = JSON.parse(fs.readFileSync(here('../assets/catalog.json'), 'utf8'));

// one colour and full colour are two listings of one building: they count together, under the one in the lists
const main = new Map(), bySlug = new Map(items.map(i => [i.slug, i])), byListing = new Map();
for (const i of items) main.set(i.slug, i.card ? i.slug : i.variants?.find(v => bySlug.get(v.slug)?.card)?.slug ?? i.slug);
for (const i of items) { const id = /\/listing\/(\d+)/.exec(i.url)?.[1]; if (id && !byListing.has(id)) byListing.set(id, main.get(i.slug)); }

const had = {}, both = {};
for (const [id, n] of Object.entries(buyers)) { const s = byListing.get(id); if (s) had[s] = (had[s] ?? 0) + n; }
for (const [pair, n] of Object.entries(pairs)) {
  const [a, b] = pair.split('|').map(id => byListing.get(id));
  if (!a || !b || a === b) continue;
  for (const [x, y] of [[a, b], [b, a]]) (both[x] ??= {})[y] = (both[x][y] ?? 0) + n;
}
const out = {};
for (const [a, others] of Object.entries(both).sort(([a], [b]) => (a < b ? -1 : 1))) {
  // most people first; between equals, the one that's less popular with everybody says more about this one
  const list = Object.entries(others).filter(([b, n]) => n >= PEOPLE && bySlug.get(b)?.card).sort(([b, n], [c, m]) => m - n || had[b] - had[c]).slice(0, MOST).map(([b]) => b);
  if (list.length) out[a] = list;
}
fs.writeFileSync(here('../assets/also.json'), JSON.stringify(out));
const n = Object.values(out).map(l => l.length);
console.log(`${n.length} models have some, ${n.filter(x => x > 1).length} have two or more, ${items.filter(i => i.card).length} models in the lists`);
