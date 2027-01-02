import type { Feed, Item } from './catalog';
import type { RealPhoto } from './real-photos';

// The list of models comes from the site, and what's saved comes from the phone. One bad line in either mustn't stop the app opening.

type Is = (v: unknown) => boolean;
const text: Is = v => typeof v === 'string', number: Is = v => typeof v === 'number' && Number.isFinite(v);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const maybe = (is: Is): Is => v => v == null || is(v);
const list = (is: Is, long = 0): Is => v => Array.isArray(v) && v.length >= long && v.every(is);
const each = (is: Is): Is => v => object(v) && Object.values(v).every(is);
const has = (parts: Record<string, Is>): Is => v => object(v) && Object.entries(parts).every(([k, is]) => is(v[k]));

const above: Is = v => typeof v === 'number' && v > 0 && v < Infinity, stars: Is = v => typeof v === 'number' && v >= 0 && v <= 5;
const picture = has({ u: text, w: above, h: above }), size = has({ key: text, ratio: maybe(number), cm: above, dim: text, days: maybe(list(number, 2)) });
const model = has({ file: text, size: list(above, 3), basis: maybe(number), turn: number, crease: number });
/** Nothing can be shown of it, or sold, without these. */
const needed = has({ slug: text, name: text, category: text, url: text, image: text, colours: list(text), sizes: Array.isArray, prices: object, model, paint: v => each(list(text))(v) && object(v) && Array.isArray(v['']) });

const plate = has({ u: text, w: above, h: above, time: text, grams: above }), cut = has({ ratio: maybe(number), cm: above, pieces: number, keys: number, dowels: number, u: text, w: above, h: above });
const some = (is: Is) => (v: unknown) => (Array.isArray(v) ? v.filter(is) : []);
const those = (is: Is) => (v: unknown) => Object.fromEntries(object(v) ? Object.entries(v).filter(([, x]) => is(x)) : []);
const or = (is: Is, other: unknown = null) => (v: unknown) => (is(v) ? v : other);
const ifAny = (tidy: (v: unknown) => unknown) => (v: unknown) => (v == null ? v : tidy(v));
/** The rest is left out if it's wrong, and the model still shows. */
const extras: Record<string, (v: unknown) => unknown> = {
  photos: some(has({ u: text })), sizes: some(size), prices: those(number), tags: some(text), reviews: some(has({ r: stars, t: text, d: maybe(text) })),
  description: or(text, ''), favourites: or(number, 0), created: or(number), from: or(number), realHeight: or(number), start: or(text), sizeWord: or(text),
  place: or(has({ city: maybe(text), country: maybe(text) })), geo: or(has({ lat: number, lng: number, north: maybe(list(number, 2)), ground: maybe(number) })),
  rating: or(has({ count: number, avg: number })), variants: ifAny(some(has({ slug: text, label: text }))),
  print: ifAny(those(has({ cm: above, time: text }))), cuts: ifAny(v => some(cut)(v).map(c => ({ ...c, plates: some(plate)(c.plates) }))),
};
const modelExtras: typeof extras = {
  mount: or(text), room: or(text), basisTo: or(text), lampNote: or(text), lamps: ifAny(some(list(number, 3))), pieces: ifAny(some(list(number, 3))),
  glows: ifAny(v => v === true), keepsFront: ifAny(v => v === true),
};
const tidy = (v: Record<string, unknown>, by: typeof extras) => ({ ...v, ...Object.fromEntries(Object.entries(by).map(([k, f]) => [k, f(v[k])])) });
function tidyItem(v: unknown): Item[] {
  if (!needed(v)) return [];
  const i = tidy(v as Record<string, unknown>, extras);
  return [{ ...i, model: tidy((v as { model: Record<string, unknown> }).model, modelExtras) } as unknown as Item];
}
const colour = has({ hex: v => typeof v === 'string' && /^#[0-9a-f]{6}/i.test(v), finish: text });

/** The site's list with any broken models left out. Null when it isn't a list of ours, or so much of it is broken that the one we have is better. */
export function tidyFeed(v: unknown): Feed | null {
  if (!object(v) || v.version !== 3 || !Array.isArray(v.items) || !object(v.palette)) return null;
  const items = v.items.flatMap(tidyItem);
  if (!items.length || items.length < v.items.length * 0.75) return null;
  return {
    version: 3, made: number(v.made) ? v.made as number : undefined, shop: text(v.shop) ? v.shop as string : '',
    palette: Object.fromEntries(Object.entries(v.palette).filter(([, c]) => colour(c))) as Feed['palette'],
    joint: picture(v.joint) ? v.joint as Feed['joint'] : undefined, trending: Array.isArray(v.trending) ? [...new Set(v.trending.filter(text) as string[])] : undefined, items: [...new Map(items.map(i => [i.slug, i])).values()],
  };
}

const web: Is = v => typeof v === 'string' && /^https:\/\//.test(v), facing: Is = v => list(number, 2)(v) && Math.hypot(...(v as number[]).slice(0, 2)) > 0;
const photo = has({ img: v => web(v) || (typeof v === 'string' && /^\/[^/]/.test(v)), dir: facing, credit: has({ author: text, licence: text, url: web, title: maybe(text) }), el: maybe(number), side: maybe(text), view: maybe(text), edit: maybe(text) });
/** A design's photos of the real building. One with nobody's name on it can't be shown. */
export const realPhotos = (v: unknown) => some(photo)(v) as RealPhoto[];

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
/** What they've written on the example design, and the keys to their comments. */
export function savedComments<T>(s: string | null) { const v = saved(s); return (Array.isArray(v) ? v.filter(has({ id: text, created: text, text, name: maybe(text), point: Array.isArray, normal: Array.isArray })) : []) as T[]; }
export function savedKeys(s: string | null) { const v = saved(s); return Object.fromEntries(object(v) ? Object.entries(v).filter(([, k]) => text(k)) : []) as Record<string, string>; }
/** The comments they don't want to see on a design: some of them, or everything from a name. */
export function savedHidden(s: string | null) { const v = saved(s), o = object(v) ? v as { ids?: unknown; names?: unknown } : {}, words = (x: unknown) => (Array.isArray(x) ? x.filter(text) as string[] : []); return { ids: words(o.ids), names: words(o.names) }; }
/** The models on their shelf. */
export function savedOwned<T>(s: string | null) { const v = saved(s); return (Array.isArray(v) ? v.filter(o => choice(o) && object(o) && text(o.slug)) : []) as T[]; }
