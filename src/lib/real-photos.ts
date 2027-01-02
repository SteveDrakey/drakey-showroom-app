import { Linking } from 'react-native';

/** A photo of the real building, on a design's page. dir: from the building out to whoever took it, level, in the model file's own directions (across, deep), and side says it in words.
    el: how far up (or down) they were from it, in degrees; it only counts on one that's tilted. view: what it shows, when that says more than the side does. edit: what was done to it. */
export type RealPhoto = { img: string; dir: [number, number]; el?: number; tilt?: boolean; side?: string; view?: string; edit?: string; credit: { author: string; title?: string; licence: string; url: string } };

const RAD = Math.PI / 180, LOW = -8, HIGH = 80;   // the 3D stops at the ground, just under level
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
/** A level photo is matched from just over level, which is how anyone looks at a model. */
const up = (p: RealPhoto) => (p.tilt ? clamp(p.el ?? 0, LOW, HIGH) : 5) * RAD;

/** Out from the building to where a photo was taken, in the file's own directions: what the 3D turns to. */
export function wayTo(p: RealPhoto) {
  const [x, z] = p.dir, l = Math.hypot(x, z), e = up(p);
  return [(x / l) * Math.cos(e), Math.sin(e), (z / l) * Math.cos(e)];
}

/** Round the building, one way: what the arrows step through. */
export const inOrder = (photos: RealPhoto[]) => [...photos].sort((a, b) => Math.atan2(a.dir[0], a.dir[1]) - Math.atan2(b.dir[0], b.dir[1]));

/** The one taken nearest the side you're looking from, as on the website (src/realphotos.js). way: the way you're looking. now: the one that's showing, kept until another's clearly nearer. */
export function nearest(photos: RealPhoto[], way: number[], now: number | null) {
  const [x, y, z] = way, flat = Math.hypot(x, z), tilts = photos.some(p => p.tilt);
  if (flat < 0.02 && !tilts) return now ?? 0;   // straight down, it's from no side
  const e = tilts ? Math.atan2(-y, flat) : 0;
  const apart = photos.map(p => {
    const round = flat < 1e-6 ? 0 : Math.acos(clamp(-(p.dir[0] * x + p.dir[1] * z) / flat / Math.hypot(...p.dir), -1, 1));
    const t = tilts ? up(p) : 0;
    return Math.acos(clamp(Math.sin(t) * Math.sin(e) + Math.cos(t) * Math.cos(e) * Math.cos(round), -1, 1));
  });
  const best = apart.indexOf(Math.min(...apart));
  return now !== null && apart[now] - apart[best] < 0.05 ? now : best;
}

export const from = (p: RealPhoto) => p.view || (p.side ? `From the ${p.side}` : 'The Real One');
export const titleOf = (p: RealPhoto) => (p.credit.title ?? '').replace(/^File:/, '') || 'The photo';
/** "CC BY-SA 3.0" is at creativecommons.org. Null for one that has no page there. */
export const deed = (licence: string) => {
  const m = /^CC (BY(?:-SA)?) (\d\.\d)$/i.exec(licence.trim());
  return m ? `https://creativecommons.org/licenses/${m[1].toLowerCase()}/${m[2]}/` : null;
};
export const openLink = (url: string) => void Linking.openURL(url).catch(() => {});
