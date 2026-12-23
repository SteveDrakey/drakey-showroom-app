import type { Item, Size } from './catalog';

const mins = (t: string) => { const h = /(\d+)h/.exec(t), m = /(\d+)m/.exec(t); return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0); };
const words = (m: number) => { const n = Math.round(m), h = Math.floor(n / 60); return h ? `${h}h ${String(n % 60).padStart(2, '0')}m` : `${n}m`; };
const over = (a: number, b: number) => Math.max(1, Math.ceil(a / b - 1e-6));

/** How a size prints: what the slicer said, or an estimate between the sizes it was asked about (src/main.js, printInfo); and how many
    pieces across, up and deep to show on the model (src/viewer.js, printPlan). Our Bambu H2C prints 32.5 x 32 cm, 32.5 tall. */
export function printing(item: Item, size?: Size) {
  if (!size) return null;
  const { size: [w, d, h], basis, turn } = item.model, k = size.cm / (size.dim === 'width' ? Math.max(w, d) : basis ?? h);
  const c = Math.abs(Math.cos(turn * Math.PI / 180)), s = Math.abs(Math.sin(turn * Math.PI / 180)), W = (w * c + d * s) * k, D = (w * s + d * c) * k;
  let across = over(W, 32.5), deep = over(D, 32), up = over(h * k, 32.5);
  if (over(W, 32) * over(D, 32.5) < across * deep) { across = over(W, 32); deep = over(D, 32.5); }
  const rows = Object.entries(item.print ?? {}).map(([r, v]) => ({ r: +r, ...v, min: mins(v.time) })).sort((a, b) => a.cm - b.cm);
  const exact = rows.find(r => (size.ratio && r.r === size.ratio) || Math.abs(r.cm - size.cm) < 0.05);
  if (exact) {
    // two towers print side by side, so it can take fewer than its outline says: then only the joins up it are sure
    if (exact.pieces !== across * deep * up) { if (across * deep === 1) up = exact.pieces; else across = deep = 1; }
    return { cuts: [across, up, deep], pieces: exact.pieces, note: exact.note, exact: true, minutes: exact.min, time: exact.time, grams: exact.grams };
  }
  if (rows.length < 2) return { cuts: [across, up, deep], pieces: across * up * deep, note: undefined, exact: false, minutes: 0, time: undefined, grams: undefined };
  let i = rows.findIndex(r => r.cm > size.cm);
  if (i <= 0) i = i === 0 ? 1 : rows.length - 1;
  const a = rows[i - 1], b = rows[i], t = Math.log(size.cm / a.cm) / Math.log(b.cm / a.cm), mix = (p: number, q: number) => Math.exp(Math.log(p) + (Math.log(q) - Math.log(p)) * t);
  const pieces = Math.max(up, Math.round(mix(a.pieces, b.pieces)));
  if (pieces !== across * deep * up) across = deep = 1;
  return { cuts: [across, up, deep], pieces, note: undefined, exact: false, minutes: mix(a.min, b.min), time: words(mix(a.min, b.min)), grams: mix(a.grams, b.grams) };
}
