import { useCallback, useRef, useState } from 'react';

// the cameras on our printers take a picture after every layer (github.com/SteveDrakey/print-preview)
const CAMERAS = 'https://print-preview-virid.vercel.app';
const PRINTERS = ['h2d', 'h2c', 'p2s', 'p1s'];

export type Frame = { layer: number; url: string; timestamp: number };
export type Camera = { id: string; name: string; frames: Frame[]; last: Frame; live: boolean };

const MIN = 60_000, HOUR = 60 * MIN, FORTNIGHT = 14 * 24 * HOUR;

/** The newest print's pictures, in the order they were taken. A picture is stored by its layer, so until a print's as tall as the one before it, that one's
 *  are still there above it (and under it, if the camera came on part way): a film of the lot jumps from one to the other. */
export function newest(images: Frame[]) {
  const all = [...images].sort((a, b) => a.timestamp - b.timestamp);
  // a printer that's switched on again sends one of whatever it did last, hours later and in the dark
  if (all.length > 1 && all.at(-1)!.layer > 1 && all.at(-1)!.timestamp - all.at(-2)!.timestamp > 2 * HOUR) all.pop();
  let from = all.length - 1;
  // quick layers can come in a little out of order; a new print starts a long way down
  while (from > 0 && all[from - 1].layer < all[from].layer + 5 && all[from].timestamp - all[from - 1].timestamp < 24 * HOUR) from--;
  return all.slice(Math.max(from, 0)).sort((a, b) => a.layer - b.layer);
}

/** Still printing? The next layer's overdue once it's taken twice as long as the last few did (as the camera site works it out). */
function going(frames: Frame[], now: number) {
  const late = frames.slice(-10), gaps = late.slice(1).map((f, i) => f.timestamp - late[i].timestamp).filter(g => g > 0).sort((a, b) => a - b);
  if (!gaps.length) return now - late.at(-1)!.timestamp < 10 * MIN;
  return now - late.at(-1)!.timestamp <= Math.min(Math.max(gaps[gaps.length >> 1] * 2, 10 * MIN), 120 * MIN);
}

async function camera(id: string): Promise<Camera | null> {
  const res = await fetch(`${CAMERAS}/api/images?printer=${id}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error('The cameras aren’t answering');
  const frames = newest(((await res.json()) as { images?: Frame[] }).images ?? []), last = frames.at(-1), now = Date.now();
  if (!last || now - last.timestamp > FORTNIGHT) return null;
  return { id, name: `Bambu ${id.toUpperCase()}`, frames, last, live: going(frames, now) };
}

const same = (a: Camera | undefined, b: Camera) => (a && a.live === b.live && a.frames.length === b.frames.length && a.last.timestamp === b.last.timestamp ? a : b);

/** What's on our printers: whatever's printing now first, then the last to finish. null until it's known.
 *  reload(true) puts them in that order. Otherwise they stay where they are: nobody wants the one they're watching to move. */
export function useWorkshop() {
  const [cameras, setCameras] = useState<Camera[] | null>(null);
  const [failed, setFailed] = useState(false);
  const shown = useRef<Camera[]>([]);
  const reload = useCallback(async (sort = false) => {
    const all = await Promise.allSettled(PRINTERS.map(camera));
    setFailed(all.every(r => r.status === 'rejected'));
    const got = all.flatMap(r => (r.status === 'fulfilled' && r.value ? [r.value] : []));
    if (!got.length && all.every(r => r.status === 'rejected')) return;
    const old = shown.current, place = (c: Camera) => { const i = old.findIndex(o => o.id === c.id); return i < 0 ? old.length : i; };
    const order = (a: Camera, b: Camera) => Number(b.live) - Number(a.live) || (a.live ? 0 : b.last.timestamp - a.last.timestamp);
    shown.current = got.map(c => same(old.find(o => o.id === c.id), c)).sort((a, b) => (sort ? order(a, b) : place(a) - place(b) || order(a, b)));
    setCameras(shown.current);
  }, []);
  return { cameras, failed, reload };
}

/** At most this many of them, and the newest: every one, or every 2nd, 4th, 8th... so a new layer doesn't change which pictures it needs. */
export function spread(frames: Frame[], most: number) {
  let every = 1;
  while (frames.length / every > most - 1) every *= 2;
  return frames.filter((_, i) => i % every === 0 || i === frames.length - 1);
}

export function ago(time: number) {
  const m = Math.max(0, Math.round((Date.now() - time) / MIN)), h = Math.round(m / 60), d = Math.round(h / 24);
  return m < 1 ? 'just now' : m < 60 ? `${m} minute${m > 1 ? 's' : ''} ago` : h < 24 ? `${h} hour${h > 1 ? 's' : ''} ago` : `${d} day${d > 1 ? 's' : ''} ago`;
}
