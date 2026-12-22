import { useCatalog, type Item } from './catalog';
import { atScale } from './choice';
import { usePrefs } from './prefs';

/** The scales the towers are sold at, biggest model first. */
export const SCALES = [400, 600, 800, 1000, 1200, 2000, 3000];

export const tallest = (items: Item[], most = 5) => items.filter(i => i.realHeight && !i.model.mount).sort((a, b) => b.realHeight! - a.realHeight!).slice(0, most);

// the ones that aren't standing there today, as our own listings tell it (Dec 2026)
const NOT_THERE: Record<string, [status: string, map: string]> = {
  'jeddah-tower': ['Being built', 'See Where It’s Going Up'], 'burj-binghatti': ['Being built', 'See Where It’s Going Up'],
  '7-south-dearborn': ['Never built', 'See Where It Was Planned'], 'grollo-tower-1997': ['Never built', 'See Where It Was Planned'],
  'metropolitan-life-north': ['Stopped at 30 floors', 'See What Was Built'], 'world-trade-center': ['Stood until 2001', 'See Where It Stood'],
};
export const status = (i: Item) => NOT_THERE[i.slug.replace(/-colour$/, '')];

const th = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

export function useTowers() {
  const { items, bySlug } = useCatalog();
  const { unit, owned, saved, scale } = usePrefs();
  const cards = items.filter(i => i.card), has = new Set(owned.map(o => o.slug));
  // a mono and a colour model of one building count once
  const same = (a: Item, b: Item) => a.slug === b.slug || !!a.variants?.some(v => v.slug === b.slug);
  const near = (a: Item, b: Item) => (a.realHeight && b.realHeight ? Math.abs(Math.log(a.realHeight / b.realHeight)) : 2) - (a.place?.city && a.place.city === b.place?.city ? 0.5 : 0);
  return {
    metres: (m: number) => (unit === 'in' ? `${Math.round(m * 3.28084).toLocaleString('en')} ft` : `${Math.round(m).toLocaleString('en')} m`),
    /** "2nd tallest", among the ones in the shop. most: only if it's that near the top */
    rank: (item: Item, most = Infinity) => {
      if (!item.realHeight) return null;
      const n = cards.filter(i => (i.realHeight ?? 0) > item.realHeight! && !same(i, item) && !i.model.mount).length + 1;
      if (n > most) return null;
      return n === 1 ? 'Tallest' : `${th(n)} tallest`;
    },
    /** worth standing next to it: theirs first, then what they want, then its neighbours and nearest in height */
    rivals: (item: Item) => {
      const first = [...owned.map(o => o.slug), ...saved].flatMap(s => bySlug.get(s) ?? []);
      const rest = cards.filter(i => i.realHeight && !i.model.mount).sort((a, b) => near(a, item) - near(b, item));
      return [...new Set([...first, ...rest])].filter(i => !same(i, item) && !i.model.mount && atScale(i, 1000)).slice(0, 12);
    },
    /** what would sit well with the ones they own: same city or a similar height, sold at their scale */
    goesWith: () => {
      const mine = owned.flatMap(o => bySlug.get(o.slug) ?? []);
      if (!mine.length) return [];
      return cards.filter(i => !has.has(i.slug) && !mine.some(m => same(m, i)) && !i.model.mount && i.realHeight && (!scale || i.sizes.some(s => s.ratio === scale)))
        .map(i => ({ i, by: Math.min(...mine.map(m => near(m, i))) })).sort((a, b) => a.by - b.by).slice(0, 10).map(x => x.i);
    },
  };
}
