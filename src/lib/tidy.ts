import type { Feed, Item } from './catalog';

// The list of models comes from the site, and what's saved comes from the phone. One bad line in either mustn't stop the app opening.

type Is = (v: unknown) => boolean;
const text: Is = v => typeof v === 'string', number: Is = v => typeof v === 'number' && Number.isFinite(v), yes: Is = v => typeof v === 'boolean';
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const maybe = (is: Is): Is => v => v == null || is(v);
const list = (is: Is, long = 0): Is => v => Array.isArray(v) && v.length >= long && v.every(is);
const each = (is: Is): Is => v => object(v) && Object.values(v).every(is);
const has = (parts: Record<string, Is>): Is => v => object(v) && Object.entries(parts).every(([k, is]) => is(v[k]));

const stars: Is = v => typeof v === 'number' && v >= 0 && v <= 5;
const picture = has({ u: text, w: number, h: number });
const item = has({
  slug: text, name: text, category: text, url: text, image: text, description: text,
  photos: list(picture), colours: list(text), tags: list(text), prices: each(number), favourites: number,
  created: maybe(number), from: maybe(number), realHeight: maybe(number), start: maybe(text), sizeWord: maybe(text),
  sizes: list(has({ key: text, ratio: maybe(number), cm: number, dim: text, days: maybe(list(number, 2)) })),
  place: maybe(has({ city: maybe(text), country: maybe(text) })),
  geo: maybe(has({ lat: number, lng: number, north: maybe(list(number, 2)), ground: maybe(number) })),
  rating: maybe(has({ count: number, avg: number })), reviews: list(has({ r: stars, t: text, d: maybe(text) })),
  variants: maybe(list(has({ slug: text, label: text }))),
  model: has({
    file: text, size: list(number, 3), basis: maybe(number), turn: number, crease: number, mount: maybe(text), room: maybe(text), basisTo: maybe(text), lampNote: maybe(text),
    lamps: maybe(list(list(number, 3))), pieces: maybe(list(list(number, 3))), glows: maybe(yes), keepsFront: maybe(yes),
  }),
  print: maybe(each(has({ cm: number, pieces: number, time: text, grams: number }))),
  cuts: maybe(list(has({ ratio: maybe(number), cm: number, pieces: number, keys: number, dowels: number, u: text, w: number, h: number }))),
  paint: v => each(list(text))(v) && object(v) && Array.isArray(v['']),
});
const colour = has({ hex: v => typeof v === 'string' && /^#[0-9a-f]{6}/i.test(v), finish: text });

/** The site's list with any broken lines left out. Null when it isn't a list of ours, or so much of it is broken that the one we have is better. */
export function tidyFeed(v: unknown): Feed | null {
  if (!object(v) || v.version !== 3 || !Array.isArray(v.items) || !object(v.palette)) return null;
  const items = v.items.filter(item) as Item[];
  if (!items.length || items.length < v.items.length * 0.75) return null;
  return {
    version: 3, made: number(v.made) ? v.made as number : undefined, shop: text(v.shop) ? v.shop as string : '',
    palette: Object.fromEntries(Object.entries(v.palette).filter(([, c]) => colour(c))) as Feed['palette'],
    joint: picture(v.joint) ? v.joint as Feed['joint'] : undefined, items: [...new Map(items.map(i => [i.slug, i])).values()],
  };
}

/** What was saved on the phone, or null if it can't be read. */
function saved(s: string | null): unknown {
  try { return s ? JSON.parse(s) : null; } catch { return null; }
}
export const savedFeed = (s: string | null) => tidyFeed(saved(s));

const choice = has({ size: maybe(text), colour: maybe(text), place: maybe(text), beside: maybe(list(text)) });
/** Slugs: the wish list. */
export function savedNames(s: string | null) { const v = saved(s); return (Array.isArray(v) ? v.filter(text) : []) as string[]; }
/** The size and colour picked for each model. */
export function savedPicks<T>(s: string | null) { const v = saved(s); return Object.fromEntries(object(v) ? Object.entries(v).filter(([, p]) => choice(p)) : []) as Record<string, T>; }
/** The private designs they've opened. */
export function savedDesigns<T>(s: string | null) { const v = saved(s); return (Array.isArray(v) ? v.filter(has({ key: text, name: text, image: maybe(text), seen: number, file: maybe(text), said: maybe(number) })) : []) as T[]; }
/** The models on their shelf. */
export function savedOwned<T>(s: string | null) { const v = saved(s); return (Array.isArray(v) ? v.filter(o => choice(o) && object(o) && text(o.slug)) : []) as T[]; }
