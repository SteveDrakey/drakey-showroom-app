import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import bundled from '@/assets/catalog.json';

import { placeOf } from './areas';
import { FEED_KEY, packed } from './keys';
import type { RealPhoto } from './real-photos';
import { savedFeed, tidyFeed } from './tidy';

export const SITE = 'https://print-showcase.drakey.co.uk';

export type Size = { key: string; ratio: number | null; cm: number; dim: string; days: number[] | null };
/** The pieces it's made in at a size, with a drawing of them. keys and dowels: how many join them. plates: each print, as it lies on the printer. */
export type Cut = { ratio: number | null; cm: number; pieces: number; keys: number; dowels: number; u: string; w: number; h: number; plates?: { u: string; w: number; h: number; time: string; grams: number }[] };
export type Review = { r: number; t: string; d?: string };
export type Item = {
  slug: string; name: string; category: string; url: string; card: boolean; image: string;
  photos: { u: string; w: number; h: number }[]; created: number | null; isNew: boolean; soon: boolean; favourites: number;
  from: number | null; prices: Record<string, number>; colours: string[]; fullColour: boolean; sizes: Size[]; start: string | null; description: string;
  place: { city?: string; country?: string } | null; realHeight: number | null; geo: { lat: number; lng: number; north?: [number, number] | null; ground?: number; area?: boolean } | null; sizeWord: string | null; rating: { count: number; avg: number } | null;
  reviews: Review[]; variants: { slug: string; label: string }[] | null; tags: string[];
  model: { file: string; size: [number, number, number]; basis: number | null; turn: number; crease: number; mount: string | null; keepsFront: boolean; room: string | null;
    basisTo: string | null; lamps: number[][]; glows: boolean; lampNote: string | null; pieces?: number[][] };
  /** from the slicer, by scale; whether the site has instructions for it; and a picture of its drawings */
  print?: Record<string, { cm: number; pieces: number; nozzle: number; time: string; grams: number; note?: string }> | null; guide?: boolean; drawing?: boolean; cuts?: Cut[];
  paint: Record<string, string[]>;
  /** a private design, made for one customer */
  design?: Design;
};
export type Change = { date: string; text: string; answers?: string[]; pics?: string[]; mesh?: string };
export type Design = {
  subtitle: string; inShop: string | null; history: Change[]; done: string[]; replies: Record<string, { text: string; date: string; no?: boolean }>; real: RealPhoto[];
};
/** The 3D files the site has now. A model that's been updated gets a new file name, and the old one goes. */
type Live = { models?: Record<string, { file?: string }> };
export type Feed = { version: number; made?: number; shop: string; palette: Record<string, { hex: string; finish: string }>; joint?: { u: string; w: number; h: number }; /** the most looked at on Etsy lately, best first: the site works it out */ trending?: string[]; items: Item[] };

const start = bundled as unknown as Feed;
/** Something from the site: null if there's no connection (or a hotel's sign-in page answers instead), undefined if the site hasn't got it. */
async function get(path: string, seconds: number): Promise<unknown> {
  try {
    const res = await fetch(SITE + path, { signal: AbortSignal.timeout(seconds * 1000) });
    return res.ok ? await res.json() : undefined;
  } catch { return null; }
}

type Value = Feed & { addDesign: (item: Item, palette: Feed['palette']) => void; bySlug: Map<string, Item>; files: Record<string, string>; /** the last time we asked, nothing answered */ offline: boolean; refresh: () => Promise<void> };
const Ctx = createContext<Value | null>(null);

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [feed, setFeed] = useState<Feed>(start);
  const [designs, setDesigns] = useState<{ items: Item[]; palette: Feed['palette'] }>({ items: [], palette: {} });
  const addDesign = useCallback((item: Item, palette: Feed['palette']) =>
    setDesigns(old => ({ items: [...old.items.filter(i => i.slug !== item.slug), item], palette: { ...old.palette, ...palette } })), []);
  const [files, setFiles] = useState<Record<string, string>>({});
  const [offline, setOffline] = useState(false);

  // The app ships with a list, then keeps the last one it fetched. A site without /app.json leaves things as they are.
  const ask = useCallback(async () => {
    // live.json is tiny. If that can't get here, we say so without waiting for the list to give up as well
    const quick = (get('/live.json', 20) as Promise<Live | null | undefined>).then(live => { if (live === null) setOffline(true); return live; });
    const [live, list] = await Promise.all([quick, packed.only ? null : get('/app.json', 60)]);
    setOffline(live === null && list === null);
    const now = Object.entries(live?.models ?? {}).flatMap(([slug, m]) => (typeof m?.file === 'string' ? [[slug, m.file]] : []));
    if (now.length) setFiles(Object.fromEntries(now));
    const next = tidyFeed(list);
    if (!next) return;
    setFeed(next);
    await AsyncStorage.setItem(FEED_KEY, JSON.stringify(next)).catch(() => {});
  }, []);
  // one at a time: on a bad signal each can take half a minute
  const asking = useRef<Promise<void>>(undefined);
  const refresh = useCallback(() => (asking.current ??= ask().finally(() => { asking.current = undefined; })), [ask]);

  useEffect(() => {
    let last = 0;
    const go = () => { if (Date.now() - last > 15 * 60_000) { last = Date.now(); void refresh(); } };
    AsyncStorage.getItem(FEED_KEY)
      .then(s => { const old = savedFeed(s); if (old) setFeed(now => ((old.made ?? 0) > (now.made ?? 0) ? old : now)); })
      .catch(() => {})
      .finally(go);
    const sub = AppState.addEventListener('change', s => { if (s === 'active') go(); });
    return () => sub.remove();
  }, [refresh]);
  // no connection: look again every so often, so everything comes back by itself
  useEffect(() => {
    if (!offline) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 15_000);
    return () => clearInterval(timer);
  }, [offline, refresh]);

  const value = useMemo(() => {
    const all = new Map(feed.items.map(i => [i.slug, i]));
    // a card's one version of it; "from" is the least any of them costs
    const items = feed.items.map(i => {
      const least = Math.min(...versionsOf(i, all).flatMap(v => v.from ?? []));
      return { ...i, place: placeOf(i), name: i.name.replace(/ in (?:multi )?colour$/i, ''), from: i.soon || least === Infinity ? i.from : least, category: i.category === 'Design' ? 'Other' : i.category };
    });
    return {
      ...feed, items, palette: { ...designs.palette, ...feed.palette }, addDesign, files, offline, refresh,
      // designs can be looked up, but never show in the shop's own lists
      bySlug: new Map([...items, ...designs.items].map(i => [i.slug, i])),
    };
  }, [feed, designs, addDesign, files, offline, refresh]);
  return <Ctx value={value}>{children}</Ctx>;
}

export function useCatalog() {
  const v = use(Ctx);
  if (!v) throw new Error('useCatalog needs CatalogProvider');
  return v;
}

/** It and its other versions: in one colour, in several. Each has its own sizes and prices. */
export const versionsOf = (i: Item, bySlug: Map<string, Item>) => [i, ...(i.variants ?? []).flatMap(v => (v.slug === i.slug ? [] : bySlug.get(v.slug) ?? []))];
/** In one colour, then in several, for one that's sold both ways. */
export function bothWays(i: Item, bySlug: Map<string, Item>) {
  const [a, b, more] = versionsOf(i, bySlug);
  return b && !more && !i.design && !a.fullColour !== !b.fullColour ? (a.fullColour ? [b, a] : [a, b]) : null;
}
/** The least it costs at a scale, in any version and colour. Undefined if it isn't sold at that one, null if the price isn't known. */
export function priceAt(i: Item, ratio: number, bySlug: Map<string, Item>) {
  const sold = versionsOf(i, bySlug).flatMap(v => v.sizes.flatMap(s => (s.ratio === ratio ? [{ v, s }] : [])));
  if (!sold.length) return undefined;
  const least = Math.min(...sold.flatMap(({ v, s }) => Object.entries(v.prices).flatMap(([k, p]) => (k.startsWith(`${s.key}|`) || k.startsWith('|') ? [p] : []))));
  return i.soon || least === Infinity ? null : least;
}

export const money = (v: number) => '£' + (Number.isInteger(v) ? v : v.toFixed(2));
export const newInShop = (i: Item) => i.isNew || (!!i.created && Date.now() / 1000 - i.created < 30 * 86400);
/** What's trending, in order. Nothing if the site hasn't said. */
export const trendingOf = (slugs: string[] | undefined, bySlug: Map<string, Item>) => (slugs ?? []).flatMap(s => { const i = bySlug.get(s); return i?.card ? [i] : []; });
/** Etsy prices are kept as "size|colour"; a listing without one of the choices leaves that side empty. */
export const priceOf = (i: Item, size?: string, colour?: string) =>
  [`${size ?? ''}|${colour ?? ''}`, `${size ?? ''}|`, `|${colour ?? ''}`, '|'].map(k => i.prices[k]).find(v => v !== undefined) ?? null;
