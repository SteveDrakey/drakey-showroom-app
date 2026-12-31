import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { useCallback, useEffect, useState } from 'react';

import type { Spot } from '@/modules/drakey-3d';

import { feedItem } from './app-feed.js';
import { SITE, useCatalog, type Change, type Design } from './catalog';
import { savedComments, savedDesigns, savedHidden, savedKeys } from './tidy';

/** A design they've opened. quiet: its link was one just to look at (comments=0). When they last looked: how many changes (seen) and answers from us (said) there were, and the 3D file. */
export type Opened = { key: string; name: string; image: string; seen: number; said?: number; file?: string; quiet?: boolean };
type Raw = {
  slug: string; name: string; subtitle?: string; in_shop?: { slug: string } | null; variants?: { slug: string }[]; history?: Change[]; done?: string[]; replies?: Design['replies'];
  model: { slots: { default: string; hex?: string; translucent?: boolean }[] };
};

const LIST = 'designs';
/** For someone with no code or link: a building from the shop, set out as a design, to see how it works. Nothing written on it leaves the phone. */
export const TRY = { key: 'example', slug: 'empire-state-building' };
const TRIED = 'example-comments';
// a private link's last part: the design's name, then ten letters and numbers nobody could guess
export const keyIn = (text: string) => /(?:^|concept\/|\s)([a-z0-9-]{3,80}-[0-9a-f]{10})(?![\w-])/.exec(text.trim())?.[1] ?? null;

export const isCode = (text: string) => /^\d{4}$/.test(text);
/** What to open for something they've typed or pasted: a code, the short link with one in it, or a private link. */
export const designIn = (text: string) => /^(\d{4})$/.exec(text.replace(/\s/g, ''))?.[1] ?? /(?:^|\/|\s)print-showcase\.drakey\.co\.uk\/(\d{4})(?![\w-])/i.exec(text)?.[1] ?? keyIn(text);

/** The same link's comments=0: just to look at, with nothing asking what they think of it or for a price. */
export const quietIn = (text: string) => ({ comments: /[?&]comments=0(?!\d)/.test(text) ? '0' : '1' });

/** A four-digit code for a design, or the design a code is for. */
async function ask(body: { key: string } | { code: string }): Promise<{ key?: string; code?: string; until?: string; error?: string }> {
  const res = await fetch(`${SITE}/api/code`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-drakey-app': Constants.expoConfig?.version ?? '0.0' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  const said = await res.json().catch(() => null) as { error?: string } | null;
  if (!said || res.status >= 500) throw new Error('The site isn’t answering');
  return said;
}
export const codeFor = (key: string) => ask({ key });
export const designAt = (code: string) => ask({ code });

async function get(key: string): Promise<Raw | null> {
  const res = await fetch(`${SITE}/c/${key}.json`, { cache: 'no-cache', signal: AbortSignal.timeout(30_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('The site isn’t answering');
  const raw = await res.json().catch(() => null) as Raw | null;   // the site answers an unknown address with its home page
  return raw?.slug === key ? raw : null;
}

/** A design that's been finished and put in the shop: its old link on the site goes to that model now. */
export async function inShop(key: string) {
  const res = await fetch(`${SITE}/concept/${key}`, { method: 'HEAD', signal: AbortSignal.timeout(30_000) });
  return /\/model\/([a-z0-9-]+)/.exec(res.url)?.[1] ?? null;
}

/** Reads a design from the site, so every page can show it like any other model. */
export function useOpenDesign() {
  const { addDesign } = useCatalog();
  return useCallback(async (key: string) => {
    const raw = await get(key);
    if (!raw) return null;
    const add = (r: Raw) => {
      const item = feedItem(r, SITE);
      item.design = { subtitle: r.subtitle ?? '', inShop: r.in_shop?.slug ?? null, history: r.history ?? [], done: r.done ?? [], replies: r.replies ?? {} };
      addDesign(item, Object.fromEntries(r.model.slots.map(s => [s.default, { hex: s.hex ?? '#D1D3D5', finish: s.translucent ? 'clear' : 'basic' }])));
      return item;
    };
    // its other versions (one colour, two colours) are designs of their own
    for (const v of raw.variants ?? []) if (v.slug !== key) void get(v.slug).then(r => r && add(r)).catch(() => {});
    return add(raw);
  }, [addDesign]);
}

/** How often we've answered: beside a comment, or in a conversation under it. */
export const answers = (all: Comment[], d: Design) => all.filter(c => c.shop && c.parent).length + Object.keys(d.replies).length;
const comments = async (key: string) => {
  const res = await fetch(`${SITE}/api/comments?key=${key}`, { signal: AbortSignal.timeout(30_000) });
  return res.ok ? (await res.json() as { comments: Comment[] }).comments : null;
};

export const opened = async () => savedDesigns<Opened>(await AsyncStorage.getItem(LIST));

const watching = new Set<() => void>();   // the lists of them on show, which change when one's been looked at
/** Puts it at the top of the list, as seen. Gives back what had been seen before. */
export async function remember(o: Partial<Opened> & { key: string }) {
  const all = await opened(), old = all.find(x => x.key === o.key);
  if (old || o.name) await AsyncStorage.setItem(LIST, JSON.stringify([{ ...old, ...o }, ...all.filter(x => x.key !== o.key)]));
  watching.forEach(f => f());
  return old;
}

/** The designs opened on this phone, and how much each has changed since. */
export function useDesigns() {
  const openDesign = useOpenDesign();
  const { bySlug } = useCatalog();
  const [list, setList] = useState<Opened[]>([]);
  const [said, setSaid] = useState<Record<string, number>>({});
  const [wrote, setWrote] = useState<Record<string, number>>({});   // comments of theirs still on it
  const reload = useCallback(async () => {
    const all = await opened().catch(() => []);
    setList(all);
    await Promise.all(all.map(async o => {
      const [item, said, keys] = await Promise.all([openDesign(o.key), comments(o.key), AsyncStorage.getItem(`comment-keys:${o.key}`)]);
      const own = savedKeys(keys);
      if (said) setWrote(old => ({ ...old, [o.key]: said.filter(c => own[c.id]).length }));
      if (item?.design && said) setSaid(old => ({ ...old, [o.key]: answers(said, item.design!) }));
    }).map(p => p.catch(() => {})));
  }, [openDesign]);
  useEffect(() => {
    const again = () => { void opened().then(setList).catch(() => {}); };
    watching.add(again);
    return () => { watching.delete(again); };
  }, []);
  const forget = async (key: string) => {
    await AsyncStorage.setItem(LIST, JSON.stringify((await opened()).filter(o => o.key !== key)));
    watching.forEach(f => f());
  };
  const news = (o: Opened) => {
    const now = bySlug.get(o.key), n = (now?.design?.history.length ?? o.seen) - o.seen, back = (said[o.key] ?? 0) - (o.said ?? said[o.key] ?? 0);
    return [!o.quiet && n > 0 && `${n} new change${n > 1 ? 's' : ''}`, !o.quiet && back > 0 && 'We’ve replied', (o.quiet || n <= 0) && o.file && now && now.model.file !== o.file && 'The model’s been updated'].filter(Boolean).join(' · ');
  };
  return { list: list.map(o => ({ ...o, news: news(o), wrote: o.quiet ? 0 : wrote[o.key] ?? 0 })), reload, forget };
}

export type Comment = {
  id: string; created: string; edited?: string; text: string; name?: string; parent?: string; shop?: boolean; point: number[]; normal: number[];
};

/** The comments on a design, which everyone with its link can see. The site keeps them (api/comments.js). */
export function useComments(key: string, skip = false) {
  const [all, setAll] = useState<Comment[] | null>(null);
  // the site gives a comment's writer its delete key, once; it stays on this phone
  const [mine, setMine] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [failed, setFailed] = useState(false);
  // what they've reported, or don't want to see: kept on this phone
  const [hidden, setHidden] = useState<ReturnType<typeof savedHidden>>({ ids: [], names: [] });
  const store = `comment-keys:${key}`, away = `comments-hidden:${key}`, here = key === TRY.key;

  const reload = useCallback(async () => {
    const now = here ? savedComments<Comment>(await AsyncStorage.getItem(TRIED)) : await comments(key).catch(() => null);
    if (now) setAll(now);
    setFailed(!now);
  }, [key, here]);
  useEffect(() => {
    if (skip) return;
    void reload().catch(() => {});
    AsyncStorage.getItem(store).then(s => setMine(savedKeys(s))).catch(() => {});
    AsyncStorage.getItem(away).then(s => setHidden(savedHidden(s))).catch(() => {});
    AsyncStorage.getItem('comment-name').then(n => { if (n) setName(n); }).catch(() => {});
  }, [reload, store, skip]);

  const send = async (method: 'POST' | 'PATCH' | 'DELETE', body: object) => {
    const res = await fetch(`${SITE}/api/comments`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, ...body }) })
      .catch(() => { throw new Error('text' in body ? 'No connection. Your words are still here: try again in a moment.' : 'No connection. Try again in a moment.'); });
    const out = await res.json().catch(() => ({})) as { error?: string; comment?: Comment; secret?: string };
    if (!res.ok) throw new Error(out.error ?? 'That didn’t work. Please try again in a minute.');
    return out;
  };
  const keep = (next: Record<string, string>) => { setMine(next); void AsyncStorage.setItem(store, JSON.stringify(next)); };
  const keepHere = (next: Comment[]) => { setAll(next); void AsyncStorage.setItem(TRIED, JSON.stringify(next)); };

  /** on: where it is, or the comment it answers. model: the file it was looking at. */
  const post = async (text: string, by: string, on: { spot: Spot; model: string } | { parent: string }) => {
    if (here) {
      const id = String(Date.now());
      keepHere([...(all ?? []), { id, created: new Date().toISOString(), text, name: by.trim() || undefined, ...('parent' in on ? { ...on, point: [], normal: [] } : { point: on.spot.point, normal: on.spot.normal }) }]);
      keep({ ...mine, [id]: 'here' });
    } else {
      const { comment, secret } = await send('POST', {
        text, name: by, ...('parent' in on ? on : { point: on.spot.point, normal: on.spot.normal, area: on.spot.area?.[0], view: { cam: on.spot.cam, target: on.spot.target }, model: on.model }),
      });
      if (comment && all) setAll([...all, comment]);
      else void reload();
      if (comment && secret) keep({ ...mine, [comment.id]: secret });
    }
    setName(by.trim());
    void AsyncStorage.setItem('comment-name', by.trim());
  };
  const edit = async (id: string, text: string) => {
    if (here) return keepHere((all ?? []).map(c => (c.id === id ? { ...c, text, edited: new Date().toISOString() } : c)));
    const { comment } = await send('PATCH', { id, text, token: mine[id] });
    if (comment) setAll(old => (old ?? []).map(c => (c.id === id ? comment : c)));
  };
  const remove = async (id: string) => {
    if (here) keepHere((all ?? []).filter(c => c.id !== id && c.parent !== id));
    else {
      await send('DELETE', { id, token: mine[id] });
      setAll(old => (old ?? []).filter(c => c.id !== id));
    }
    const { [id]: _, ...rest } = mine;
    keep(rest);
  };
  /** Somebody else's: it can be reported, or hidden. */
  const theirs = (c: Comment) => !c.shop && !mine[c.id];
  const isHidden = (c: Comment) => theirs(c) && (hidden.ids.includes(c.id) || hidden.names.includes(c.name ?? ''));
  const hide = (next: typeof hidden) => { setHidden(next); void AsyncStorage.setItem(away, JSON.stringify(next)); };
  /** Tells us about a comment, and hides it here. */
  const report = async (c: Comment) => {
    if (!here) await send('POST', { report: c.id });
    hide({ ...hidden, ids: [...hidden.ids, c.id] });
  };
  const hideFrom = (name: string) => hide({ ...hidden, names: [...hidden.names, name] });
  const showHidden = () => hide({ ids: [], names: [] });
  return { all, failed, mine, name, post, edit, remove, reload, theirs, isHidden, report, hideFrom, showHidden };
}

const RULES = 'comment-rules';
/** The rules for comments, agreed to once, before the first one. */
export const agreed = async () => (await AsyncStorage.getItem(RULES).catch(() => null)) === 'yes';
export const agree = () => AsyncStorage.setItem(RULES, 'yes').catch(() => {});
