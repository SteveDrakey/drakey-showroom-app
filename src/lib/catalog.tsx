import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import bundled from '@/assets/catalog.json';

export const SITE = 'https://print-showcase.drakey.co.uk';

export type Size = { key: string; ratio: number | null; cm: number; dim: string; days: number[] | null };
/** How it's cut at a size, with a drawing of it. keys and dowels: how many join the pieces. */
export type Cut = { ratio: number | null; cm: number; pieces: number; keys: number; dowels: number; u: string; w: number; h: number };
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
  subtitle: string; inShop: string | null; history: Change[]; done: string[]; replies: Record<string, { text: string; date: string; no?: boolean }>;
};
/** The 3D files the site has now. A model that's been updated gets a new file name, and the old one goes. */
type Live = { models?: Record<string, { file?: string }> };
type Feed = { version: number; made?: number; shop: string; palette: Record<string, { hex: string; finish: string }>; joint?: { u: string; w: number; h: number }; items: Item[] };

const KEY = 'feed-v3';
const start = bundled as unknown as Feed;
const good = (f: unknown): f is Feed => {
  const x = f as Feed | null;
  return x?.version === 3 && Array.isArray(x.items) && x.items.length > 0 && !!x.palette;
};

type Value = Feed & { addDesign: (item: Item, palette: Feed['palette']) => void; bySlug: Map<string, Item>; files: Record<string, string>; refresh: () => Promise<void> };
const Ctx = createContext<Value | null>(null);

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [feed, setFeed] = useState<Feed>(start);
  const [designs, setDesigns] = useState<{ items: Item[]; palette: Feed['palette'] }>({ items: [], palette: {} });
  const addDesign = useCallback((item: Item, palette: Feed['palette']) =>
    setDesigns(old => ({ items: [...old.items.filter(i => i.slug !== item.slug), item], palette: { ...old.palette, ...palette } })), []);
  const [files, setFiles] = useState<Record<string, string>>({});

  // The app ships with a list, then keeps the last one it fetched. A site without /app.json leaves things as they are.
  const refresh = useCallback(async () => {
    try {
      const live = await (await fetch(`${SITE}/live.json`)).json() as Live;
      const now = Object.entries(live.models ?? {}).flatMap(([slug, m]) => (m.file ? [[slug, m.file]] : []));
      if (now.length) setFiles(Object.fromEntries(now));
    } catch { /* offline: keep what we have */ }
    try {
      const res = await fetch(`${SITE}/app.json`);
      if (!res.ok) return;
      const next: unknown = await res.json();
      if (!good(next)) return;
      setFeed(next);
      await AsyncStorage.setItem(KEY, JSON.stringify(next));
    } catch { /* offline: keep what we have */ }
  }, []);

  useEffect(() => {
    let last = 0;
    const go = () => { if (Date.now() - last > 15 * 60_000) { last = Date.now(); void refresh(); } };
    AsyncStorage.getItem(KEY)
      .then(s => { const old: unknown = s ? JSON.parse(s) : null; if (good(old) && (old.made ?? 0) > (start.made ?? 0)) setFeed(old); })
      .catch(() => {})
      .finally(go);
    const sub = AppState.addEventListener('change', s => { if (s === 'active') go(); });
    return () => sub.remove();
  }, [refresh]);

  const value = useMemo(() => {
    const all = new Map(feed.items.map(i => [i.slug, i]));
    // a card's one version of it; "from" is the least any of them costs
    const items = feed.items.map(i => {
      const least = Math.min(...versionsOf(i, all).flatMap(v => v.from ?? []));
      return { ...i, name: i.name.replace(/ in multi colour$/i, ''), from: i.soon || least === Infinity ? i.from : least, category: i.category === 'Design' ? 'Other' : i.category };
    });
    return {
      ...feed, items, palette: { ...designs.palette, ...feed.palette }, addDesign, files, refresh,
      // designs can be looked up, but never show in the shop's own lists
      bySlug: new Map([...items, ...designs.items].map(i => [i.slug, i])),
    };
  }, [feed, designs, addDesign, files, refresh]);
  return <Ctx value={value}>{children}</Ctx>;
}

export function useCatalog() {
  const v = use(Ctx);
  if (!v) throw new Error('useCatalog needs CatalogProvider');
  return v;
}

/** It and its other versions: in one colour, in several. Each has its own sizes and prices. */
export const versionsOf = (i: Item, bySlug: Map<string, Item>) => [i, ...(i.variants ?? []).flatMap(v => (v.slug === i.slug ? [] : bySlug.get(v.slug) ?? []))];
/** The least it costs at a scale, in any version and colour. Undefined if it isn't sold at that one, null if the price isn't known. */
export function priceAt(i: Item, ratio: number, bySlug: Map<string, Item>) {
  const sold = versionsOf(i, bySlug).flatMap(v => v.sizes.flatMap(s => (s.ratio === ratio ? [{ v, s }] : [])));
  if (!sold.length) return undefined;
  const least = Math.min(...sold.flatMap(({ v, s }) => Object.entries(v.prices).flatMap(([k, p]) => (k.startsWith(`${s.key}|`) || k.startsWith('|') ? [p] : []))));
  return i.soon || least === Infinity ? null : least;
}

export const money = (v: number) => '£' + (Number.isInteger(v) ? v : v.toFixed(2));
export const newInShop = (i: Item) => i.isNew || (!!i.created && Date.now() / 1000 - i.created < 30 * 86400);
/** Etsy prices are kept as "size|colour"; a listing without one of the choices leaves that side empty. */
export const priceOf = (i: Item, size?: string, colour?: string) =>
  [`${size ?? ''}|${colour ?? ''}`, `${size ?? ''}|`, `|${colour ?? ''}`, '|'].map(k => i.prices[k]).find(v => v !== undefined) ?? null;
