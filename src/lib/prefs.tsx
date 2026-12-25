import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { getLocales } from 'expo-localization';
import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { Drakey3DView } from '@/modules/drakey-3d';

import { savedNames, savedOwned, savedPicks } from './tidy';

/** The most models that stand side by side. */
export const MOST = 5;
/** And of the ones they own, on their own shelf. The website's 3D, on a phone that can't draw its own, has room for fewer. */
export const SHELF = Drakey3DView ? 10 : 6;

type Unit = 'cm' | 'in';
type Value = { owned: Own[]; isOwned: (slug: string) => boolean; own: (slug: string, as: Pick | null) => void; scale: number | null; setScale: (n: number | null) => void; saved: string[]; isSaved: (slug: string) => boolean; toggle: (slug: string, as?: Pick) => void; wants: Record<string, Pick>; want: (slug: string, as: Pick) => void; picks: Record<string, Pick>; pick: (slug: string, p: Pick) => void; unit: Unit; setUnit: (u: Unit) => void; place: string; setPlace: (id: string) => void; things: string[]; setThings: (ids: string[]) => void; len: (cm: number) => string };
const Ctx = createContext<Value | null>(null);

// what the phone is set to measure in, until they pick
const guess = (): Unit => (getLocales()[0]?.measurementSystem === 'us' ? 'in' : 'cm');

/** What's been picked for a model, shared by its page and your room. */
export type Pick = { size?: string; colour?: string; place?: string; beside?: string[] };
/** One that's already on their shelf, as they have it. */
export type Own = { slug: string; size?: string; colour?: string };

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<string[]>([]);
  const [owned, setOwned] = useState<Own[]>([]);
  // the scale they collect at: models open at it, and stand together at it
  const [scale, setScaleState] = useState<number | null>(null);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  // the size and colour each wish is for: looking at others afterwards doesn't change it
  const [wants, setWants] = useState<Record<string, Pick>>({});
  const [place, setPlaceState] = useState('office');
  const [things, setThings] = useState(['can']);
  const [unit, setUnitState] = useState<Unit>(guess);

  useEffect(() => {
    // whatever's been tapped before these arrive stays
    AsyncStorage.getItem('saved').then(s => { const was = savedNames(s); if (was.length) setSaved(old => [...new Set([...old, ...was])]); }).catch(() => {});
    AsyncStorage.getItem('wants').then(s => { const was = savedPicks<Pick>(s); setWants(old => ({ ...was, ...old })); }).catch(() => {});
    AsyncStorage.getItem('owned').then(s => { const was = savedOwned<Own>(s); if (was.length) setOwned(old => [...old, ...was.filter(o => !old.some(x => x.slug === o.slug))]); }).catch(() => {});
    AsyncStorage.getItem('picks').then(s => { const was = savedPicks<Pick>(s); setPicks(old => ({ ...was, ...old })); }).catch(() => {});
    AsyncStorage.getItem('scale').then(s => { if (Number(s) > 0) setScaleState(Number(s)); }).catch(() => {});
    AsyncStorage.getItem('place').then(p => { if (p) setPlaceState(p); }).catch(() => {});
    AsyncStorage.getItem('unit').then(u => { if (u === 'cm' || u === 'in') setUnitState(u); }).catch(() => {});
  }, []);

  const want = useCallback((slug: string, as: Pick) => setWants(old => {
    const next = { ...old, [slug]: { size: as.size, colour: as.colour } };
    void AsyncStorage.setItem('wants', JSON.stringify(next));
    return next;
  }), []);
  const toggle = useCallback((slug: string, as?: Pick) => {
    void Haptics.selectionAsync().catch(() => {});
    if (as) want(slug, as);
    setSaved(old => {
      const next = old.includes(slug) ? old.filter(s => s !== slug) : [slug, ...old];
      void AsyncStorage.setItem('saved', JSON.stringify(next));
      return next;
    });
  }, [want]);
  /** Puts one on their shelf, in a size and colour, or takes it off with null. What they own they needn't wish for. */
  const own = useCallback((slug: string, as: Pick | null) => {
    void Haptics.selectionAsync().catch(() => {});
    if (as) setSaved(old => {
      if (!old.includes(slug)) return old;
      const next = old.filter(s => s !== slug);
      void AsyncStorage.setItem('saved', JSON.stringify(next));
      return next;
    });
    setOwned(old => {
      const mine = as && { slug, size: as.size, colour: as.colour };
      const next = !mine ? old.filter(o => o.slug !== slug) : old.some(o => o.slug === slug) ? old.map(o => (o.slug === slug ? mine : o)) : [mine, ...old];
      void AsyncStorage.setItem('owned', JSON.stringify(next));
      return next;
    });
  }, []);
  const setScale = useCallback((n: number | null) => { setScaleState(n); void AsyncStorage.setItem('scale', String(n ?? '')); }, []);
  const pick = useCallback((slug: string, p: Pick) => setPicks(old => {
    const next = { ...old, [slug]: { ...old[slug], ...p } };
    void AsyncStorage.setItem('picks', JSON.stringify(next));
    return next;
  }), []);
  const setUnit = useCallback((u: Unit) => { setUnitState(u); void AsyncStorage.setItem('unit', u); }, []);

  const setPlace = useCallback((id: string) => { setPlaceState(id); void AsyncStorage.setItem('place', id); }, []);

  const value = useMemo(() => ({
    owned, isOwned: (s: string) => owned.some(o => o.slug === s), own, scale, setScale,
    saved, isSaved: (s: string) => saved.includes(s), toggle, wants, want, picks, pick, unit, setUnit, place, setPlace, things, setThings,
    len: (cm: number) => (unit === 'cm' ? `${+cm.toFixed(1)} cm` : `${+(cm / 2.54).toFixed(1)} in`),
  }), [owned, own, scale, setScale, saved, toggle, wants, want, picks, pick, unit, setUnit, place, setPlace, things]);
  return <Ctx value={value}>{children}</Ctx>;
}

export function usePrefs() {
  const v = use(Ctx);
  if (!v) throw new Error('usePrefs needs PrefsProvider');
  return v;
}
