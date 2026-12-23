import { useCallback, useState } from 'react';

// the cameras on our printers take a picture after every layer (github.com/SteveDrakey/print-preview)
const CAMERAS = 'https://print-preview-virid.vercel.app';
const PRINTERS = ['h2d', 'h2c', 'p2s', 'p1s'];

export type Frame = { layer: number; url: string; timestamp: number };
export type Camera = { id: string; name: string; frames: Frame[]; last: Frame; live: boolean };

const MIN = 60_000, FORTNIGHT = 14 * 24 * 60 * MIN;

/** Still printing? The next layer's overdue once it's taken twice as long as the last few did (as the camera site works it out). */
function going(frames: Frame[], now: number) {
  const late = frames.slice(-10), gaps = late.slice(1).map((f, i) => f.timestamp - late[i].timestamp).filter(g => g > 0).sort((a, b) => a - b);
  if (!gaps.length) return now - late.at(-1)!.timestamp < 10 * MIN;
  return now - late.at(-1)!.timestamp <= Math.min(Math.max(gaps[gaps.length >> 1] * 2, 10 * MIN), 120 * MIN);
}

async function camera(id: string): Promise<Camera | null> {
  const res = await fetch(`${CAMERAS}/api/images?printer=${id}`);
  if (!res.ok) throw new Error('The cameras aren’t answering');
  const frames = ((await res.json()) as { images?: Frame[] }).images ?? [], last = frames.at(-1), now = Date.now();
  if (!last || now - last.timestamp > FORTNIGHT) return null;
  return { id, name: `Bambu ${id.toUpperCase()}`, frames, last, live: going(frames, now) };
}

/** What's on our printers: whatever's printing now first, then the last to finish. null until it's known. */
export function useWorkshop() {
  const [cameras, setCameras] = useState<Camera[] | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    const all = await Promise.allSettled(PRINTERS.map(camera));
    setFailed(all.every(r => r.status === 'rejected'));
    const got = all.flatMap(r => (r.status === 'fulfilled' && r.value ? [r.value] : []));
    if (got.length || all.some(r => r.status === 'fulfilled')) setCameras(got.sort((a, b) => Number(b.live) - Number(a.live) || b.last.timestamp - a.last.timestamp));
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
