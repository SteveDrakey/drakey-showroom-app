import type { Item, Size } from './catalog';

const mins = (t: string) => { const h = /(\d+)h/.exec(t), m = /(\d+)m/.exec(t); return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0); };

/** How long a printer takes over a size: what the slicer said, or an estimate between the sizes it was asked about. 0: not known. */
export function printMinutes(item: Item, size?: Size) {
  if (!size) return 0;
  const rows = Object.entries(item.print ?? {}).map(([r, v]) => ({ r: +r, cm: v.cm, min: mins(v.time) })).sort((a, b) => a.cm - b.cm);
  const exact = rows.find(r => (size.ratio && r.r === size.ratio) || Math.abs(r.cm - size.cm) < 0.05);
  if (exact) return exact.min;
  if (rows.length < 2) return 0;
  let i = rows.findIndex(r => r.cm > size.cm);
  if (i <= 0) i = i === 0 ? 1 : rows.length - 1;
  const a = rows[i - 1], b = rows[i], t = Math.log(size.cm / a.cm) / Math.log(b.cm / a.cm);
  return Math.exp(Math.log(a.min) + (Math.log(b.min) - Math.log(a.min)) * t);
}

function measured(item: Item, size: Size) {
  const { size: [w, d, h], basis } = item.model, k = size.cm / (size.dim === 'width' ? Math.max(w, d) : basis ?? h);
  return { tall: h * k, wide: Math.max(w, d) * k };
}
/** Too tall for our smaller printers. Up to there they mostly print in one piece. */
export const isBig = (item: Item, size: Size) => { const { tall, wide } = measured(item, size); return tall > 25.6 || wide > 32; };
/** Too big for the biggest one, so it's always in pieces. */
export const tooBig = (item: Item, size: Size) => { const { tall, wide } = measured(item, size); return tall > 32.5 || wide > 32; };

/** Drawn at more than one size, the drawing nearest to the one they've picked. */
export const nearestCut = (cuts: Item['cuts'], size?: Size) => (cuts ?? []).reduce<NonNullable<Item['cuts']>[number] | undefined>(
  (best, c) => (best && Math.abs(Math.log(best.cm / (size?.cm ?? 60))) <= Math.abs(Math.log(c.cm / (size?.cm ?? 60))) ? best : c), undefined);

/** The one that stands in for a model we haven't drawn the cut of. */
export const EXAMPLE = 'burj-khalifa';
export const hasCut = (item: Item, example?: Item) => !!item.cuts?.length
  || (!!example?.cuts?.length && !item.model.mount && !item.model.pieces?.length && item.sizes.some(s => isBig(item, s)));
