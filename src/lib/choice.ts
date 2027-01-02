import type { NativeModel } from '@/modules/drakey-3d';

import { SITE, useCatalog, type Item } from './catalog';
import { usePrefs, type Pick } from './prefs';
import { tally } from './search';

type Size = Item['sizes'][number];

/** The size and colour picked for a model; else the scale they collect at (not for one being made for them); else what the website opens on. */
export function chosen(item: Item, p: Pick = {}, scale: number | null = null) {
  return {
    size: item.sizes.find(s => s.key === p.size) ?? (scale && !item.design ? item.sizes.find(s => s.ratio === scale) : null) ?? item.sizes.find(s => s.key === item.start) ?? item.sizes[0],
    colour: item.colours.find(c => c === p.colour) ?? item.colours.find(c => c === 'Full Colour') ?? item.colours[0],
  };
}

/** What a size measures, where it isn't simply how tall it is. */
export const measures = (item: Item, s: { dim: string }) => (s.dim === 'width' ? item.sizeWord ?? 'wide' : item.model.basisTo ? `to ${item.model.basisTo}` : '');

export function useChoice(item: Item) {
  const { picks, pick, len, scale } = usePrefs();
  return {
    ...chosen(item, picks[item.slug], scale),
    pickSize: (size: string) => pick(item.slug, { size }),
    pickColour: (colour: string) => pick(item.slug, { colour }),
    sizeLabel: (s: Size) => `${s.ratio ? `1:${s.ratio} · ` : ''}${len(s.cm)} ${measures(item, s)}`.trim(),
  };
}

/** How they most likely have one they're adding: as they've just picked it, else at the scale they collect, or the one most of theirs are. */
export function useMine() {
  const { picks, owned, scale } = usePrefs(), { bySlug } = useCatalog();
  const usual = scale ?? Number(tally(owned, o => { const r = bySlug.get(o.slug)?.sizes.find(s => s.key === o.size)?.ratio; return r ? String(r) : null; })[0]?.[0]);
  return (item: Item): Pick => {
    const p = picks[item.slug];
    return { size: p?.size ?? item.sizes.find(s => s.ratio === usual)?.key ?? (item.sizes.length === 1 ? item.sizes[0].key : undefined), colour: p?.colour ?? (item.colours.length === 1 ? item.colours[0] : undefined) };
  };
}

/** A model in the words of a list: 1:1000 · Silver. */
export function inWords(item: Item, as: Pick | undefined, len: (cm: number) => string) {
  const s = item.sizes.find(x => x.key === as?.size);
  return [s && (s.ratio ? `1:${s.ratio}` : len(s.cm)), as?.colour].filter(Boolean).join(' · ');
}

/** The scale a group stands at: the one they collect at, or the first model's. */
export function useGroupScale(items: Item[]) {
  const { picks, scale } = usePrefs();
  return scale ?? (items[0] && ratioOf(items[0], chosen(items[0], picks[items[0].slug]).size)) ?? 1000;
}

/** How big it is at a scale, sold at it or not. Null when nobody's written down what scale it is. */
export function atScale(item: Item, ratio: number) {
  const { basis, size: [, , h] } = item.model, known = item.sizes.find(s => s.ratio);
  return item.sizes.find(s => s.ratio && Math.abs(s.ratio - ratio) < 0.5)
    ?? (known ? { cm: known.cm * known.ratio! / ratio, dim: known.dim } : item.realHeight ? { cm: item.realHeight * ((basis ?? h) / h) * 100 / ratio, dim: 'height' } : null);
}

/** Any five towers that can stand together at one scale, none of them the ones that are out. */
export const anyFive = (items: Item[], out: string[] = []) =>
  items.filter(i => i.card && !i.model.mount && i.category === 'Skyscrapers' && !out.includes(i.slug) && atScale(i, 1000)).map(i => [Math.random(), i] as const).sort((a, b) => a[0] - b[0]).slice(0, 5).map(x => x[1]);

/** The colours they're standing in, for a link to them. */
export function useColours(items: Item[], mine: boolean) {
  const { picks, owned } = usePrefs();
  return Object.fromEntries(items.map(i => [i.slug, chosen(i, (mine ? owned.find(o => o.slug === i.slug) : undefined) ?? picks[i.slug]).colour ?? '']));
}

/** How tall it would be at a scale, to its very top, in cm. */
export function tallAt(item: Item, ratio: number) {
  const s = atScale(item, ratio), { size: [w, d, h], basis } = item.model;
  return s ? s.cm * h / (s.dim === 'width' ? Math.max(w, d) : basis ?? h) : 0;
}

/** The scale of a size, worked out from the real building where it isn't one of the usual ones. */
export const ratioOf = (item: Item, s?: Size) => s?.ratio ?? (s && s.dim !== 'width' && item.realHeight ? Math.round(item.realHeight * ((item.model.basis ?? item.model.size[2]) / item.model.size[2]) * 100 / s.cm) : null);

/** What the native 3D view needs. ratio: all of them at that scale. mine: the size and colour they own it in. */
export function useNativeModels(items: Item[], { ratio, mine }: { ratio?: number | null; mine?: boolean } = {}): NativeModel[] {
  const { palette, files } = useCatalog();
  const { picks, owned, scale } = usePrefs();
  return items.map(item => {
    const { model } = item, own = mine ? owned.find(o => o.slug === item.slug) : undefined;
    const pick = chosen(item, own ?? picks[item.slug], scale), { colour = '' } = pick, [w, d, h] = model.size, tall = model.basis ?? h;
    let size: { cm: number; dim: string } | undefined = pick.size;
    if (ratio) size = atScale(item, ratio) ?? size;
    return {
      slug: item.slug, url: `${SITE}/${files[item.slug] ?? model.file}`, turn: model.turn, crease: model.crease,
      mount: model.mount ?? '', keepsFront: model.keepsFront, lamps: model.lamps ?? [], glows: !!model.glows, pieces: model.pieces ?? [],
      scale: size ? size.cm / 100 / (size.dim === 'width' ? Math.max(w, d) : tall) : 0.001,
      colours: (item.paint[colour] ?? item.paint['']).map(n => palette[n] ?? { hex: '#D1D3D5', finish: 'basic' }),
    };
  });
}
