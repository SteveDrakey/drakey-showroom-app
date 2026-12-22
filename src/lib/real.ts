import type { Item } from './catalog';

const RAD = Math.PI / 180, clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** Where to look at the real one from, to see the side of the model you're looking at. Follows the website (src/earth.js).
    way: the way you're looking, in the file's own directions. Few models say which way is north; without it, from the south. */
export function realView(item: Item, way: number[] | null) {
  const geo = item.geo!, tall = item.realHeight ?? 150, [x, y, z] = way ?? [0, -0.4, -1];
  let heading = 0;
  if (geo.north) {
    const [nx, nz] = geo.north;
    heading = (Math.atan2(x * -nz + z * nx, x * nx + z * nz) / RAD + 360) % 360;
  }
  return { at: [geo.lat, geo.lng], heading, pitch: clamp(90 - Math.atan2(-y, Math.hypot(x, z)) / RAD, 35, 75), distance: geo.area ? Math.max(1800, tall * 4) : Math.max(300, tall * 2.1) };
}

export function earthLink(item: Item, { heading, pitch }: { heading: number; pitch: number }) {
  const { lat, lng, area, ground } = item.geo!, tall = item.realHeight ?? 150;
  const d = area ? Math.max(1500, tall * 4) : Math.max(250, tall * 2.4), a = (ground ?? 0) + (area ? 0 : tall * 0.4);
  return `https://earth.google.com/web/@${lat},${lng},${a.toFixed(0)}a,${d.toFixed(0)}d,35y,${heading.toFixed(1)}h,${pitch.toFixed(1)}t,0r`;
}

/** The street nearest a spot out on the side you're looking from, turned to face it (Google's documented Maps link). */
export function streetLink(item: Item, { heading }: { heading: number }) {
  const { lat, lng } = item.geo!, tall = item.realHeight ?? 150, d = clamp(2 * tall, 250, 900), back = (heading + 180) * RAD, R = 6371000;
  const la = lat + d * Math.cos(back) / R / RAD, ln = lng + d * Math.sin(back) / (R * Math.cos(lat * RAD)) / RAD;
  return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${la.toFixed(6)},${ln.toFixed(6)}&heading=${heading.toFixed(0)}&pitch=${clamp(Math.atan(0.4 * tall / d) / RAD, 0, 40).toFixed(0)}&fov=80`;
}
