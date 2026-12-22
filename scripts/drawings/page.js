// The website's architect's drawings (src/plans.js), on a page of their own for the app: just the sheets, no website round them.
// The app says what to draw: window.start({ slug, name, url, crease, yaw, parts, scale, ratio, unit, bottom }), then unit() and save().
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { openPlans } from 'site/plans.js';
import css from 'site/style.css?inline';

const tell = (t, more) => window.ReactNativeWebView?.postMessage(JSON.stringify({ t, ...more }));
const listeners = new Set();
let unit = 'cm';

// only the drawings' own rules, and the page that holds them
const sheet = new CSSStyleSheet();
sheet.replaceSync(css);
const rules = [];
const keep = list => { for (const r of list) r.cssRules && r.media ? rules.push(`@media ${r.media.mediaText} {${[...r.cssRules].filter(x => x.selectorText?.includes('plans')).map(x => x.cssText).join('')}}`) : r.selectorText?.includes('plans') && rules.push(r.cssText); };
keep(sheet.cssRules);
document.head.insertAdjacentHTML('beforeend', `<style>html, body { margin: 0; height: 100%; background: #1c1a17; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; font-family: -apple-system, sans-serif; } ${rules.join('\n')} .plans { padding-bottom: var(--bottom, 0px); box-sizing: border-box; } .plans-bar { display: none; } .plans-body { -webkit-overflow-scrolling: touch; }</style>`);

// saving is a download on the website; here the app takes the picture and offers it to share
const click = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function () {
  if (!this.download) return click.call(this);
  void fetch(this.href).then(r => r.blob()).then(b => { const f = new FileReader(); f.onload = () => tell('picture', { data: f.result.split(',')[1] }); f.readAsDataURL(b); }).catch(() => tell('nopicture'));
};

// SHA-256, by hand: the browser's own is only there for pages it's sure came over https
function sha256(text) {
  const bytes = [...new TextEncoder().encode(text)], n = bytes.length, h = [], k = [];
  for (let c = 2; h.length < 64; c++) if (!h.some((_, i) => c % primes[i] === 0) || !h.length) { primes[h.length] = c; const f = x => ((x - Math.floor(x)) * 2 ** 32) | 0; h.push(f(c ** 0.5)); k.push(f(c ** (1 / 3))); }
  h.length = 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i > 3 ? 0 : (n * 8) >>> (i * 8) & 255);
  const turn = (x, r) => x >>> r | x << 32 - r;
  for (let at = 0; at < bytes.length; at += 64) {
    const w = [];
    let [a, b, c, d, e, f, g, x] = h;
    for (let i = 0; i < 64; i++) {
      w[i] = i < 16 ? bytes[at + i * 4] << 24 | bytes[at + i * 4 + 1] << 16 | bytes[at + i * 4 + 2] << 8 | bytes[at + i * 4 + 3]
        : (turn(w[i - 2], 17) ^ turn(w[i - 2], 19) ^ w[i - 2] >>> 10) + w[i - 7] + (turn(w[i - 15], 7) ^ turn(w[i - 15], 18) ^ w[i - 15] >>> 3) + w[i - 16] | 0;
      const p = x + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + (e & f ^ ~e & g) + k[i] + w[i] | 0, q = (turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
      [a, b, c, d, e, f, g, x] = [p + q | 0, a, b, c, d + p | 0, e, f, g];
    }
    [a, b, c, d, e, f, g, x].forEach((v, i) => { h[i] = h[i] + v | 0; });
  }
  return h.flatMap(v => [24, 16, 8, 0].map(s => v >>> s & 255));
}
const primes = [];

// AES-256 in counter mode, by hand for the same reason: the site locks its model files (its api/_lock.js)
function unlock(bytes, key) {
  const S = new Uint8Array(256), x2 = v => (v << 1 ^ (v & 128 ? 0x11b : 0)) & 255;
  for (let p = 1, q = 1, first = true; first || p !== 1; first = false) { p ^= x2(p); q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255; if (q & 128) q ^= 9; const r = n => (q << n | q >>> 8 - n) & 255; S[p] = q ^ r(1) ^ r(2) ^ r(3) ^ r(4) ^ 99; }
  S[0] = 99;
  const w = new Uint8Array(240); w.set(key);
  for (let i = 32, c = 1; i < 240; i += 4) {
    let t = [w[i - 4], w[i - 3], w[i - 2], w[i - 1]];
    if (i % 32 === 0) { t = [S[t[1]] ^ c, S[t[2]], S[t[3]], S[t[0]]]; c = x2(c); } else if (i % 32 === 16) t = t.map(v => S[v]);
    for (let k = 0; k < 4; k++) w[i + k] = w[i + k - 32] ^ t[k];
  }
  const T = [0, 1, 2, 3].map(r => Uint32Array.from({ length: 256 }, (_, i) => { const s = S[i], a = x2(s), v = [a, s, s, a ^ s]; return (v[-r & 3] << 24 | v[1 - r & 3] << 16 | v[2 - r & 3] << 8 | v[3 - r & 3]) >>> 0; }));
  const K = Uint32Array.from({ length: 60 }, (_, i) => (w[4 * i] << 24 | w[4 * i + 1] << 16 | w[4 * i + 2] << 8 | w[4 * i + 3]) >>> 0);
  const iv = [4, 8, 12].map(i => bytes[i] << 24 | bytes[i + 1] << 16 | bytes[i + 2] << 8 | bytes[i + 3]), out = bytes.slice(16, bytes.length - 16);
  for (let at = 0, n = 2; at < out.length; at += 16, n++) {
    let a = iv[0] ^ K[0], b = iv[1] ^ K[1], c = iv[2] ^ K[2], d = n ^ K[3];
    for (let r = 4; r < 56; r += 4) {
      const p = T[0][a >>> 24] ^ T[1][b >>> 16 & 255] ^ T[2][c >>> 8 & 255] ^ T[3][d & 255] ^ K[r], q = T[0][b >>> 24] ^ T[1][c >>> 16 & 255] ^ T[2][d >>> 8 & 255] ^ T[3][a & 255] ^ K[r + 1];
      const s = T[0][c >>> 24] ^ T[1][d >>> 16 & 255] ^ T[2][a >>> 8 & 255] ^ T[3][b & 255] ^ K[r + 2]; d = T[0][d >>> 24] ^ T[1][a >>> 16 & 255] ^ T[2][b >>> 8 & 255] ^ T[3][c & 255] ^ K[r + 3]; a = p; b = q; c = s;
    }
    const e = [a, b, c, d];
    for (let i = 0; i < 16 && at + i < out.length; i++) { const col = i >> 2, row = i & 3; out[at + i] ^= S[e[col + row & 3] >>> 24 - 8 * row & 255] ^ K[56 + col] >>> 24 - 8 * row & 255; }
  }
  return out;
}

async function model({ slug, url, crease, parts }) {
  const file = new URL(url).pathname;               // the page says it's the website's own, so the site needn't let others in
  const [res, ask] = await Promise.all([fetch(file), fetch('/api/keys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file: file.slice(1) }) }).then(r => r.ok ? r.json() : null, () => null)]);
  if (!res.ok) throw new Error(`model ${res.status}`);
  let bytes = new Uint8Array(await res.arrayBuffer());
  const key = sha256(slug);
  if (String.fromCharCode(...bytes.subarray(0, 4)) === 'DRK2') { if (!ask?.key) throw new Error('no key'); bytes = unlock(bytes, Uint8Array.from(atob(ask.key), c => c.charCodeAt(0))); }
  for (let i = 0; i < bytes.length; i++) bytes[i] ^= key[i & 31] ^ ((i * 131) & 255);
  const src = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer, '')).scene;
  const kit = [], seen = new Set();
  src.traverse(o => {
    if (o.isMesh) o.geometry = toCreasedNormals(o.geometry, THREE.MathUtils.degToRad(crease));
    const n = /part(\d+)/.exec(o.name);
    if (n && +n[1] < parts && !seen.has(o.name)) { seen.add(o.name); kit.push({ node: o, home: o.position.clone() }); }
  });
  const pivot = new THREE.Group();
  pivot.add(src);
  return { model: pivot, parts: kit };
}

window.start = async o => {
  try {
    unit = o.unit;
    document.documentElement.style.setProperty('--bottom', `${o.bottom || 0}px`);
    const view = { ...(await model(o)), yaw: THREE.MathUtils.degToRad(o.yaw), scaleFactor: () => o.scale, hold() {} };
    await openPlans(view, { slug: o.slug, name: o.name, unit: () => unit, setUnit: window.unit, onUnit: f => { listeners.add(f); return () => listeners.delete(f); }, ratio: () => o.ratio, approx: () => false, back() {} });
    tell('ready');
  } catch (e) { tell('failed', { why: String(e) }); }
};
window.unit = u => { if (u !== unit) { unit = u; listeners.forEach(f => f()); } };
window.save = () => document.querySelector('.plans-save')?.click();
tell('waiting');
