// Checks DrakeyMesh.cpp on real models from the site against meshoptimizer's own decoder.
// g++ -O2 -std=c++17 -fsanitize=address,undefined -o mesh mesh.cpp ../ios/DrakeyMesh.cpp && npm i --no-save meshoptimizer && node mesh.test.mjs
import { spawnSync } from 'node:child_process';
import { createDecipheriv, createHash } from 'node:crypto';
import fs from 'node:fs';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;
const here = p => new URL(p, import.meta.url);
const run = (args, input) => {
  const r = spawnSync(here('mesh').pathname, args.map(String), { input, maxBuffer: 2 ** 30 });
  return { code: r.status, out: r.stdout, err: r.stderr.toString() };
};
const items = JSON.parse(fs.readFileSync(here('../../../assets/catalog.json'), 'utf8')).items;
const live = (await (await fetch('https://print-showcase.drakey.co.uk/live.json')).json()).models;
const PRINT = !!process.env.PRINT;   // only how they print
fs.mkdirSync('layers', { recursive: true });
const pick = process.argv.length > 2 ? process.argv.slice(2) : ['one-wtc', 'jeddah-tower', 'central-park-tower-colour', 'palais-de-justice-brussels', 'metropolitan-life-north-colour', 'the-address-downtown-colour'];
let bad = 0;
const sub3 = (a, b) => a.map((x, i) => x - b[i]), dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// the whole flat face round a triangle, as the site's viewer.js does it (lightFace)
function website(f, ix, tri) {
  const at = i => [f[ix[i] * 6], f[ix[i] * 6 + 1], f[ix[i] * 6 + 2]], n = ix.length / 3, low = [1e30, 1e30, 1e30], high = [-1e30, -1e30, -1e30];
  for (let i = 0; i < f.length; i += 6) for (let c = 0; c < 3; c++) { low[c] = Math.min(low[c], f[i + c]); high[c] = Math.max(high[c], f[i + c]); }
  const tol = 1e-4 * Math.hypot(...sub3(high, low)), of = t => {
    const [a, b, c] = [0, 1, 2].map(k => at(t * 3 + k)), x = cross(sub3(b, a), sub3(c, a)), l = Math.hypot(...x);
    return { corners: [a, b, c].map(p => p.map(v => Math.round(v * 1000)).join()), n: x.map(v => v / (l || 1)), l, mid: a.map((_, k) => (a[k] + b[k] + c[k]) / 3) };
  };
  const first = of(tri), edges = new Map(), flat = new Map();
  for (let t = 0; t < n; t++) {
    const x = t === tri ? first : of(t);
    if (!x.l || (t !== tri && !(dot3(x.n, first.n) > 0.9995 && Math.abs(dot3(sub3(x.mid, first.mid), first.n)) < tol))) continue;
    x.sides = [0, 1, 2].map(k => [x.corners[k], x.corners[(k + 1) % 3]].sort().join('|'));
    flat.set(t, x);
    for (const e of x.sides) edges.set(e, [...(edges.get(e) ?? []), t]);
  }
  const seen = new Set([tri]), todo = [tri];
  let area = 0;
  while (todo.length) { const x = flat.get(todo.pop()); area += x.l / 2; for (const e of x.sides) for (const u of edges.get(e)) if (!seen.has(u)) { seen.add(u); todo.push(u); } }
  return { many: seen.size, area };
}
// the edges to draw, as the site's viewer.js finds them (featureLines): how many, how long they are in all, and where they start
function lines(f, ix, deg) {
  const seen = new Map(), id = [], cos = Math.cos(deg * Math.PI / 180), open = new Map(), out = [];
  for (let i = 0; i < f.length / 6; i++) { const k = `${f[i * 6] + 0},${f[i * 6 + 1] + 0},${f[i * 6 + 2] + 0}`; if (!seen.has(k)) seen.set(k, i); id.push(seen.get(k)); }
  const at = i => [f[i * 6], f[i * 6 + 1], f[i * 6 + 2]];
  for (let t = 0; t < ix.length; t += 3) {
    const c = [0, 1, 2].map(k => id[ix[t + k]]);
    if (new Set(c).size < 3) continue;
    const x = cross(sub3(at(c[1]), at(c[0])), sub3(at(c[2]), at(c[0]))), l = Math.hypot(...x);
    if (!l) continue;
    const n = x.map(v => v / l);
    for (let k = 0; k < 3; k++) {
      const a = Math.min(c[k], c[(k + 1) % 3]), b = Math.max(c[k], c[(k + 1) % 3]), key = a * 1e8 + b, other = open.get(key);
      if (!other) { open.set(key, n); continue; }
      if (dot3(n, other) < cos) out.push([a, b, Math.hypot(...sub3(at(a), at(b)))]);
      open.delete(key);
    }
  }
  return out;
}
const check = (ok, what) => { if (!ok) { bad++; console.log('  FAIL', what); } };
for (const slug of pick) {
  const item = items.find(i => i.slug === slug), file = live[slug]?.file ?? item.model.file;
  let b = new Uint8Array(await (await fetch('https://print-showcase.drakey.co.uk/' + file)).arrayBuffer());
  if (Buffer.from(b.subarray(0, 4)).toString() === 'DRK2') {      // locked: the site gives out one file's key at a time
    const ask = await (await fetch('https://print-showcase.drakey.co.uk/api/keys', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Drakey-App': '1.0' }, body: JSON.stringify({ file }) })).json();
    const open = createDecipheriv('aes-256-gcm', Buffer.from(ask.key, 'base64'), b.subarray(4, 16));
    open.setAuthTag(b.subarray(-16));
    b = new Uint8Array(Buffer.concat([open.update(b.subarray(16, -16)), open.final()]));
  }
  const k = createHash('sha256').update(slug).digest();
  for (let i = 0; i < b.length; i++) b[i] ^= k[i & 31] ^ ((i * 131) & 255);
  const jl = new DataView(b.buffer).getUint32(12, true), j = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jl))), bin = b.subarray(28 + jl);
  const views = j.bufferViews.map((v, n) => {
    const e = v.extensions.EXT_meshopt_compression, src = bin.subarray(e.byteOffset ?? 0, (e.byteOffset ?? 0) + e.byteLength);
    const want = new Uint8Array(e.count * e.byteStride);
    MeshoptDecoder.decodeGltfBuffer(want, e.count, e.byteStride, src, e.mode, e.filter);
    check(!e.filter || e.filter === 'NONE', `view ${n} uses filter ${e.filter}`);
    const tri = e.mode === 'TRIANGLES', got = run(tri ? ['t', e.count] : ['v', e.count, e.byteStride], src);
    const w = !tri ? want : new Uint8Array(new Uint32Array(e.byteStride === 2 ? new Uint16Array(want.buffer) : new Uint32Array(want.buffer)).buffer);
    check(got.code === 0 && Buffer.compare(got.out, Buffer.from(w.buffer)) === 0, `view ${n} ${e.mode} (${got.code}) ${got.err.slice(0, 300)}`);
    for (const cut of [0, 1, 40, src.length >> 1, src.length - 1]) {   // a broken download must be refused or misread, never crash
      const c = run(tri ? ['t', e.count] : ['v', e.count, e.byteStride], src.subarray(0, cut)).code;
      check(c !== null && c < 90, `view ${n} cut to ${cut} crashed`);
    }
    return { want, e };
  });
  const whole = [];   // every part of it, for how it prints
  // where each part stands in the file: moved and sized by its node, and by the ones that is in (none of the site's are turned)
  const place = new Map(), visit = (n, k, t) => {
    const node = j.nodes[n], s = node.scale ?? [1, 1, 1], d = node.translation ?? [0, 0, 0], K = k.map((v, c) => v * s[c]), T = t.map((v, c) => v + k[c] * d[c]);
    check(!node.rotation && !node.matrix, `node ${n} is turned`);
    if (node.mesh !== undefined) place.set(node.mesh, { K, T });
    for (const c of node.children ?? []) visit(c, K, T);
  };
  for (const n of j.scenes[j.scene ?? 0].nodes) visit(n, [1, 1, 1], [0, 0, 0]);
  for (const [mi, m] of j.meshes.entries()) for (const p of m.primitives) {
    const A = j.accessors[p.attributes.POSITION], I = j.accessors[p.indices], V = views[A.bufferView], X = views[I.bufferView];
    const xyz = new Float32Array(A.count * 3), dv = new DataView(V.want.buffer);
    for (let i = 0; i < A.count; i++) for (let c = 0; c < 3; c++) {
      const at = (A.byteOffset ?? 0) + i * V.e.byteStride;
      xyz[i * 3 + c] = A.componentType === 5126 ? dv.getFloat32(at + c * 4, true) : dv.getUint16(at + c * 2, true);
    }
    const raw = I.componentType === 5123 ? new Uint16Array(X.want.buffer, I.byteOffset ?? 0, I.count) : new Uint32Array(X.want.buffer, I.byteOffset ?? 0, I.count);
    const deg = item.model.crease ?? 32, t = performance.now();
    const r = run(['c', A.count, I.count, deg], Buffer.concat([Buffer.from(xyz.buffer), Buffer.from(new Uint32Array(raw).buffer)]));
    const ms = Math.round(performance.now() - t);
    if (r.code !== 0) { check(false, `crease ${r.code} ${r.err.slice(0, 300)}`); continue; }
    const [nv, ni] = r.err.split(' ').map(Number), f = new Float32Array(r.out.buffer, r.out.byteOffset, nv * 6), ix = new Uint32Array(r.out.buffer, r.out.byteOffset + nv * 24, ni);
    {
      const { K, T } = place.get(mi), g = Float32Array.from(f, (v, i) => (i % 6 < 3 ? v * K[i % 6] + T[i % 6] : v));
      whole.push({ nv, ni, f: g, bytes: Buffer.concat([Buffer.from(g.buffer), r.out.subarray(nv * 24)]) });
    }
    if (PRINT) continue;
    // a tap finds the same first triangle as working it out the long way
    const mid = [0, 1, 2].map(c => { let a = Infinity, b = -Infinity; for (let i = c; i < f.length; i += 6) { a = Math.min(a, f[i]); b = Math.max(b, f[i]); } return [(a + b) / 2, b - a]; });
    for (let k = 0; k < 12; k++) {
      const turn = k * 0.55, o = [mid[0][0] + Math.sin(turn) * 900, mid[1][0] + (k % 4 - 1.5) * mid[1][1] * 0.2, mid[2][0] + Math.cos(turn) * 900];
      const to = [mid[0][0] + (k % 3 - 1) * mid[0][1] * 0.2, o[1], mid[2][0]], d = to.map((x, c) => (x - o[c]) / 900);
      let best = 1e9;
      for (let i = 0; i < ni; i += 3) {
        const [a, u, v] = [0, 1, 2].map(c => ix[i + c] * 6).map(q => [f[q], f[q + 1], f[q + 2]]), n = cross(sub3(u, a), sub3(v, a)), facing = dot3(n, d);
        if (facing >= 0) continue;
        const t = dot3(n, sub3(a, o)) / facing;
        if (t <= 0 || t >= best) continue;
        const h = o.map((x, c) => x + d[c] * t);
        if ([[a, u], [u, v], [v, a]].every(([p1, p2]) => dot3(cross(sub3(p2, p1), sub3(h, p1)), n) >= -1e-6 * dot3(n, n))) best = t;
      }
      const [hit, far, which, many, area] = run(['r', nv, ni, ...o, ...d], r.out).out.toString().split(' ').map(Number);
      check(best > 1e8 ? !hit : !!hit && Math.abs(far - best) < 0.02, `tap ${k}: ${hit} ${far}, should be ${best}`);
      if (hit && k < 4) { const w = website(f, ix, which); check(w.many === many && Math.abs(w.area - area) <= Math.max(0.01, w.area * 1e-4), `face ${k}: ${many} triangles, ${area}, should be ${w.many}, ${w.area}`); }
    }
    // the lines on it are the ones the site draws, lying on the model, and a limit keeps the longest
    {
      const angle = Math.max(40, deg + 10), want = lines(f, ix, angle), wide = 0.1, clear = 0.05, long = want.map(e => e[2]).sort((a, b) => b - a), sum = a => a.reduce((x, y) => x + y, 0);
      for (const most of [1e6, 500]) {
        const e = run(['e', nv, ni, angle, wide, clear, most], r.out);
        if (!want.length) { check(e.code === 3, `no lines, but ${e.code}`); continue; }
        if (e.code) { check(false, `lines ${e.code} ${e.err.slice(0, 300)}`); continue; }
        const [ev, ei] = e.err.split(' ').map(Number), v = new Float32Array(e.out.buffer.slice(e.out.byteOffset, e.out.byteOffset + ev * 12)), x = new Uint32Array(e.out.buffer.slice(e.out.byteOffset + ev * 12, e.out.byteOffset + ev * 12 + ei * 4)), n = ev / 6;
        const p = i => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]];
        let total = 0, off = 0;
        for (let i = 0; i < n; i++) { total += Math.hypot(...sub3(p(i * 6 + 1), p(i * 6))); for (let k = 2; k < 6; k++) if (Math.abs(Math.hypot(...sub3(p(i * 6 + k), p(i * 6 + k % 2))) - wide) > 0.12) off++; }
        const should = sum(long.slice(0, most));
        // two edges as long as each other can go either way at the float's last digit, and one right at the angle can too
        check(Math.abs(n - Math.min(want.length, most)) <= want.length * 1e-3 && Math.abs(total - should) <= should * 2e-3 + 0.01, `lines: ${n}, ${total.toFixed(1)} mm, should be ${Math.min(want.length, most)}, ${should.toFixed(1)}`);
        check(ei === n * 12 && x.every(i => i < ev) && !off && v.every(Number.isFinite), `lines: ${off} strips stray from their edge`);
      }
      console.log(`  ${want.length} lines`);
    }
    // every normal is a unit, faces its own triangle, and is within the crease of it
    let off = 0, len = 0, worst = 1;
    for (let i = 0; i < ni; i += 3) {
      const P = [0, 1, 2].map(c => ix[i + c] * 6), [a, u, v] = P.map(q => [f[q], f[q + 1], f[q + 2]]);
      const e1 = u.map((x, c) => x - a[c]), e2 = v.map((x, c) => x - a[c]);
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n);
      for (const q of P) {
        const N = [f[q + 3], f[q + 4], f[q + 5]], d = (N[0] * n[0] + N[1] * n[1] + N[2] * n[2]) / l;
        if (Math.abs(Math.hypot(...N) - 1) > 1e-3) len++;
        if (d < Math.cos((deg + 1) * Math.PI / 180)) off++;
        worst = Math.min(worst, d);
      }
    }
    check(!len, `${len} normals aren't units`);
    check(off < ni * 1e-4, `${off} normals turn too far`);
    console.log(`${slug}: ${ni / 3} triangles of ${I.count / 3}, ${nv} vertices, ${ms} ms, furthest normal ${(Math.acos(Math.min(1, worst)) * 180 / Math.PI).toFixed(1)} deg`);
  }
  // how it prints, at the size it opens at
  let tall = 0;
  for (const { f } of whole) for (let i = 1; i < f.length; i += 6) tall = Math.max(tall, f[i]);
  const s = item.sizes.find(s => s.key === item.start) ?? item.sizes[0], [w, d, h] = item.model.size, real = s.cm * 10 / (s.dim === 'width' ? Math.max(w, d) : item.model.basis ?? h);
  const r = run(['p', real, `layers/${slug}`, ...whole.flatMap(p => [p.nv, p.ni])], Buffer.concat(whole.map(p => p.bytes)));
  console.log(`${slug} prints: ${r.out.toString()}`);
  check(r.code === 0, `print ${r.code} ${r.err.slice(0, 400)}`);
}
console.log(bad ? `${bad} FAILED` : 'all good');
process.exit(bad ? 1 : 0);
