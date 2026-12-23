// How a model prints: cut into layers, each one drawn the way our printers draw it. Two walls, solid lines where there's nothing
// above or below, and the wavy gyroid fill everywhere else. Worked out on the phone from the model itself.
#include "DrakeyMesh.h"
#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <new>
#include <numeric>
#include <vector>

namespace {
struct P2 { float x, z; };
P2 operator+(P2 a, P2 b) { return {a.x + b.x, a.z + b.z}; }
P2 operator-(P2 a, P2 b) { return {a.x - b.x, a.z - b.z}; }
P2 operator*(P2 a, float k) { return {a.x * k, a.z * k}; }
float dot(P2 a, P2 b) { return a.x * b.x + a.z * b.z; }
float length(P2 a) { return std::sqrt(dot(a, a)); }
/// The right-hand side of the way it goes, seen from above. For the outline of a section that's the outside.
P2 side(P2 a, P2 b) { const P2 d = b - a; const float l = length(d); return l > 0 ? P2{-d.z / l, d.x / l} : P2{0, 0}; }

/// Where one triangle meets the layer, with the plastic on the left.
struct Cut { P2 a, b; uint8_t part; };
struct Line { std::vector<P2> at; std::vector<uint8_t> part; bool closed = false; };   // part: one for each stretch between two points

struct Part {
  std::vector<float> v;           // x y z nx ny nz
  std::vector<uint32_t> order;    // its triangles, the ones that are finished first first
  std::vector<float> top, foot;   // of each, in that order
};

uint64_t key(P2 p) {
  p.x += 0.0f; p.z += 0.0f;   // -0 is 0
  uint32_t a, b;
  std::memcpy(&a, &p.x, 4);
  std::memcpy(&b, &p.z, 4);
  return (uint64_t)a << 32 | b;
}

/// Loose stretches put end to end.
std::vector<Line> chain(const std::vector<Cut> &s) {
  std::vector<std::pair<uint64_t, uint32_t>> from(s.size());
  std::vector<uint64_t> ends(s.size());
  for (uint32_t i = 0; i < s.size(); i++) { from[i] = {key(s[i].a), i}; ends[i] = key(s[i].b); }
  std::sort(from.begin(), from.end());
  std::sort(ends.begin(), ends.end());
  std::vector<bool> used(s.size(), false);
  std::vector<Line> out;
  auto walk = [&](uint32_t i) {
    Line l;
    l.at.push_back(s[i].a);
    const uint64_t home = key(s[i].a);
    for (;;) {
      used[i] = true;
      l.at.push_back(s[i].b);
      l.part.push_back(s[i].part);
      const uint64_t k = key(s[i].b);
      if (k == home) { l.closed = true; break; }
      auto n = std::lower_bound(from.begin(), from.end(), std::make_pair(k, 0u));
      while (n != from.end() && n->first == k && used[n->second]) ++n;
      if (n == from.end() || n->first != k) break;
      i = n->second;
    }
    out.push_back(std::move(l));
  };
  for (uint32_t i = 0; i < s.size(); i++) if (!used[i] && !std::binary_search(ends.begin(), ends.end(), key(s[i].a))) walk(i);
  for (uint32_t i = 0; i < s.size(); i++) if (!used[i]) walk(i);
  return out;
}

/// Leaves out the points that make less than `tol` of difference.
void simplify(Line &l, float tol) {
  const size_t n = l.at.size();
  if (n < 4) return;
  Line out;
  out.closed = l.closed;
  out.at.push_back(l.at[0]);
  size_t last = 0;
  for (size_t i = 1; i + 1 < n; i++) {
    bool keep = l.part[i] != l.part[last] || i - last > 60;
    const P2 a = l.at[last], d = l.at[i + 1] - a;
    const float far = dot(d, d);
    for (size_t j = last + 1; j <= i && !keep; j++) {
      const P2 p = l.at[j] - a;
      const float t = far > 0 ? std::min(std::max(dot(p, d) / far, 0.0f), 1.0f) : 0;
      keep = length(p - d * t) > tol;
    }
    if (!keep) continue;
    out.at.push_back(l.at[i]);
    out.part.push_back(l.part[last]);
    last = i;
  }
  out.at.push_back(l.at[n - 1]);
  out.part.push_back(l.part[last]);
  l = std::move(out);
}

/// Which way to push each point so both its neighbours move over by one.
std::vector<P2> corners(const Line &l) {
  const size_t n = l.at.size();
  std::vector<P2> out(n);
  for (size_t i = 0; i < n; i++) {
    const bool first = i == 0, last = i + 1 == n;
    P2 a = !first ? side(l.at[i - 1], l.at[i]) : l.closed ? side(l.at[n - 2], l.at[n - 1]) : side(l.at[0], l.at[1]);
    P2 b = !last ? side(l.at[i], l.at[i + 1]) : l.closed ? side(l.at[0], l.at[1]) : a;
    const P2 m = a + b;
    const float k = dot(m, m);
    out[i] = k < 0.5f ? b : m * (2 / k);   // no longer than twice as far, round a point
  }
  return out;
}

/// Ends that all but touch, joined up.
void join(std::vector<Line> &lines, float near) {
  std::vector<Line> open, out;
  for (Line &l : lines) (l.closed ? out : open).push_back(std::move(l));
  if (open.size() > 3000) { for (Line &l : open) out.push_back(std::move(l)); open.clear(); }
  std::vector<bool> used(open.size(), false);
  for (size_t i = 0; i < open.size(); i++) {
    if (used[i]) continue;
    used[i] = true;
    Line l = std::move(open[i]);
    for (;;) {
      size_t best = open.size();
      float far = near;
      for (size_t j = i + 1; j < open.size(); j++) {
        if (used[j]) continue;
        const float d = length(open[j].at.front() - l.at.back());
        if (d < far) { far = d; best = j; }
      }
      if (l.at.size() > 3 && length(l.at.front() - l.at.back()) <= far) {
        l.at.back() = l.at.front();
        l.closed = true;
        break;
      }
      if (best == open.size()) break;
      used[best] = true;
      l.at.back() = (l.at.back() + open[best].at.front()) * 0.5f;
      l.at.insert(l.at.end(), open[best].at.begin() + 1, open[best].at.end());
      l.part.insert(l.part.end(), open[best].part.begin(), open[best].part.end());
    }
    out.push_back(std::move(l));
  }
  lines = std::move(out);
}

enum : uint8_t { EMPTY, SOLID, EDGE, UNSURE };

/// A layer on squared paper: the outline drawn on it, and what's plastic between the lines.
struct Paper {
  long nx = 0, nz = 0;
  float x0 = 0, z0 = 0, square = 1, height = 0;
  std::vector<uint8_t> is;

  uint8_t at(P2 p) const {
    const float i = (p.x - x0) / square, j = (p.z - z0) / square;
    return i >= 0 && j >= 0 && i < (float)nx && j < (float)nz ? is[(size_t)((long)j * nx + (long)i)] : (uint8_t)EMPTY;
  }
  bool in(P2 p) const { const uint8_t v = at(p); return v == SOLID || v == EDGE; }
  /// What's on the outside of a stretch of outline, a square or two off.
  uint8_t outside(const Cut &c) const {
    const P2 mid = (c.a + c.b) * 0.5f, way = side(c.a, c.b) * square;
    for (float k : {1.0f, 1.6f, 2.2f}) { const uint8_t v = at(mid + way * k); if (v != EDGE) return v; }
    return EDGE;
  }
};

/// near: layers worked out before, to settle what this one's own faces don't.
Paper draw(const std::vector<Cut> &cuts, float height, float square, const std::vector<Paper> &near) {
  Paper p;
  p.height = height;
  if (cuts.empty()) return p;
  P2 lo = cuts[0].a, hi = lo;
  for (const Cut &c : cuts) for (const P2 q : {c.a, c.b}) { lo = {std::min(lo.x, q.x), std::min(lo.z, q.z)}; hi = {std::max(hi.x, q.x), std::max(hi.z, q.z)}; }
  p.square = square = std::max(square, std::max(hi.x - lo.x, hi.z - lo.z) / 1000);
  p.x0 = lo.x - square * 2.5f;
  p.z0 = lo.z - square * 2.5f;
  p.nx = (long)((hi.x - lo.x) / square) + 6;
  p.nz = (long)((hi.z - lo.z) / square) + 6;
  const size_t n = (size_t)(p.nx * p.nz);
  p.is.assign(n, EMPTY);
  for (const Cut &c : cuts) {
    const P2 d = c.b - c.a;
    const int steps = (int)(length(d) / square * 2.5f) + 1;
    for (int i = 0; i <= steps; i++) {
      const P2 q = c.a + d * ((float)i / (float)steps);
      p.is[(size_t)((long)((q.z - p.z0) / square) * p.nx + (long)((q.x - p.x0) / square))] = EDGE;
    }
  }
  // every space between the lines gets a number. 1 is all round the outside
  std::vector<uint32_t> number(n, 0), todo;
  uint32_t many = 0;
  for (size_t s = 0; s < n; s++) {
    if (number[s] || p.is[s] == EDGE) continue;
    number[s] = ++many;
    todo.push_back((uint32_t)s);
    while (!todo.empty()) {
      const long i = todo.back(), x = i % p.nx, z = i / p.nx;
      todo.pop_back();
      auto go = [&](long k) { if (!number[(size_t)k] && p.is[(size_t)k] != EDGE) { number[(size_t)k] = many; todo.push_back((uint32_t)k); } };
      if (x > 0) go(i - 1);
      if (x + 1 < p.nx) go(i + 1);
      if (z > 0) go(i - p.nx);
      if (z + 1 < p.nz) go(i + p.nx);
    }
  }
  // the faces round a space say whether it's plastic: their backs are to it
  std::vector<float> yes(many + 1, 0), no(many + 1, 0);
  for (const Cut &c : cuts) {
    const float l = length(c.b - c.a);
    const P2 way = side(c.a, c.b) * (square * 1.5f);
    const int bits = std::min((int)(l / square / 3) + 1, 200);
    for (int i = 0; i < bits; i++) {
      const P2 q = c.a + (c.b - c.a) * (((float)i + 0.5f) / (float)bits);
      for (int s : {-1, 1}) {
        const P2 t = q + way * (float)s;
        const long x = (long)((t.x - p.x0) / square), z = (long)((t.z - p.z0) / square);
        if (x < 0 || z < 0 || x >= p.nx || z >= p.nz) continue;
        const uint32_t k = number[(size_t)(z * p.nx + x)];
        if (k) (s < 0 ? yes : no)[k] += l / (float)bits;
      }
    }
  }
  std::vector<uint8_t> what(many + 1, EDGE);
  bool ask = false;
  for (uint32_t k = 1; k <= many; k++) {
    const float all = yes[k] + no[k];
    what[k] = k == 1 ? EMPTY : all <= 0 ? SOLID : std::abs(yes[k] - no[k]) < all * 0.2f ? UNSURE : yes[k] > no[k] ? SOLID : EMPTY;
    ask |= what[k] == UNSURE;
  }
  if (ask && !near.empty()) {
    std::vector<uint32_t> size(many + 1, 0), seen(many + 1, 0);
    for (uint32_t k : number) size[k]++;
    std::vector<std::vector<P2>> spots(many + 1);
    for (size_t s = 0; s < n; s++) {
      const uint32_t k = number[s];
      if (what[k] != UNSURE || seen[k]++ % (size[k] / 60 + 1)) continue;
      spots[k].push_back({p.x0 + ((float)((long)s % p.nx) + 0.5f) * square, p.z0 + ((float)((long)s / p.nx) + 0.5f) * square});
    }
    std::vector<const Paper *> by;
    for (const Paper &q : near) by.push_back(&q);
    std::sort(by.begin(), by.end(), [&](const Paper *a, const Paper *b) { return std::abs(a->height - height) < std::abs(b->height - height); });
    if (by.size() > 16) by.resize(16);
    for (uint32_t k = 1; k <= many; k++) {
      if (what[k] != UNSURE) continue;
      for (const Paper *q : by) {
        size_t full = 0, bare = 0;
        for (const P2 s : spots[k]) { const uint8_t v = q->at(s); full += v == SOLID; bare += v == EMPTY; }
        if ((full + bare) * 2 < spots[k].size()) continue;
        what[k] = full >= bare ? SOLID : EMPTY;
        break;
      }
      if (what[k] == UNSURE) what[k] = SOLID;
    }
  }
  for (size_t s = 0; s < n; s++) if (p.is[s] != EDGE) p.is[s] = what[number[s]];
  return p;
}

/// From one line to whichever's nearest, as a printer does to save time.
void nearest(std::vector<Line> &lines, P2 &from) {
  if (lines.size() > 4000) { if (!lines.empty()) from = lines.back().at.back(); return; }
  for (size_t i = 0; i < lines.size(); i++) {
    size_t best = i;
    float far = std::numeric_limits<float>::infinity();
    bool back = false;
    for (size_t j = i; j < lines.size(); j++) {
      const P2 a = lines[j].at.front() - from, b = lines[j].at.back() - from;
      if (dot(a, a) < far) { far = dot(a, a); best = j; back = false; }
      if (!lines[j].closed && dot(b, b) < far) { far = dot(b, b); best = j; back = true; }
    }
    std::swap(lines[i], lines[best]);
    if (back) { std::reverse(lines[i].at.begin(), lines[i].at.end()); std::reverse(lines[i].part.begin(), lines[i].part.end()); }
    from = lines[i].at.back();
  }
}
}

struct dk_print {
  std::vector<Part> parts;
  std::vector<Paper> near;     // layers all the way up it, roughly
  std::vector<float> work;     // how much there is to print at each of them, for a line as wide as 1
  std::vector<float> round;

  std::vector<Cut> section(float h) const {
    std::vector<Cut> out;
    for (size_t n = 0; n < parts.size(); n++) {
      const Part &p = parts[n];
      for (size_t t = (size_t)(std::upper_bound(p.top.begin(), p.top.end(), h) - p.top.begin()); t < p.top.size(); t++) {
        if (p.foot[t] > h) continue;
        P2 in{0, 0}, on{0, 0};
        for (int e = 0; e < 3; e++) {
          const float *a = &p.v[p.order[t * 3 + (size_t)e] * (size_t)6], *b = &p.v[p.order[t * 3 + (size_t)(e + 1) % 3] * (size_t)6];
          const bool falls = a[1] > h;
          if (falls == (b[1] > h)) continue;
          if (falls) std::swap(a, b);   // always worked out from the lower end, so two triangles agree on the point they share to the last bit
          const float k = (h - a[1]) / (b[1] - a[1]);
          (falls ? in : on) = {a[0] + (b[0] - a[0]) * k, a[2] + (b[2] - a[2]) * k};
        }
        if (key(in) != key(on)) out.push_back({in, on, (uint8_t)n});
      }
    }
    return out;
  }
};

dk_print *dk_print_new(void) { return new (std::nothrow) dk_print; }
void dk_print_free(dk_print *p) { delete p; }

int dk_print_add(dk_print *print, const float *vertices, size_t count, const uint32_t *indices, size_t n) {
  if (!print || !count || n % 3 || print->parts.size() > 254) return 1;
  for (size_t i = 0; i < n; i++) if (indices[i] >= count) return 2;
  try {
    Part p;
    p.v.assign(vertices, vertices + count * 6);
    const size_t many = n / 3;
    std::vector<float> top(many), foot(many);
    for (size_t t = 0; t < many; t++) {
      const float a = vertices[indices[t * 3] * (size_t)6 + 1], b = vertices[indices[t * 3 + 1] * (size_t)6 + 1], c = vertices[indices[t * 3 + 2] * (size_t)6 + 1];
      if (!std::isfinite(a + b + c)) return 2;
      top[t] = std::max(a, std::max(b, c));
      foot[t] = std::min(a, std::min(b, c));
    }
    std::vector<uint32_t> by(many);
    std::iota(by.begin(), by.end(), 0u);
    std::sort(by.begin(), by.end(), [&](uint32_t a, uint32_t b) { return top[a] != top[b] ? top[a] < top[b] : a < b; });
    p.order.resize(n);
    p.top.resize(many);
    p.foot.resize(many);
    for (size_t t = 0; t < many; t++) {
      for (size_t c = 0; c < 3; c++) p.order[t * 3 + c] = indices[by[t] * (size_t)3 + c];
      p.top[t] = top[by[t]];
      p.foot[t] = foot[by[t]];
    }
    print->parts.push_back(std::move(p));
    return 0;
  } catch (const std::bad_alloc &) { return 4; }
}

const uint32_t *dk_print_order(const dk_print *p, size_t part) { return part < p->parts.size() ? p->parts[part].order.data() : nullptr; }

int dk_print_upto(const dk_print *print, size_t part, float h, size_t *whole, dk_mesh *cut) {
  *cut = dk_mesh{};
  *whole = 0;
  if (part >= print->parts.size()) return 1;
  try {
    const Part &p = print->parts[part];
    const size_t first = (size_t)(std::upper_bound(p.top.begin(), p.top.end(), h) - p.top.begin());
    *whole = first * 3;
    std::vector<float> out;
    for (size_t t = first; t < p.top.size(); t++) {
      if (p.foot[t] >= h) continue;
      float ring[4][6];
      int n = 0;
      for (size_t e = 0; e < 3; e++) {
        const float *a = &p.v[p.order[t * 3 + e] * (size_t)6], *b = &p.v[p.order[t * 3 + (e + 1) % 3] * (size_t)6];
        if (a[1] <= h && n < 4) std::memcpy(ring[n++], a, 24);
        if ((a[1] > h) == (b[1] > h) || n > 3) continue;
        const float *lo = a[1] > h ? b : a, *hi = a[1] > h ? a : b, k = (h - lo[1]) / (hi[1] - lo[1]);
        for (int c = 0; c < 6; c++) ring[n][c] = lo[c] + (hi[c] - lo[c]) * k;
        n++;
      }
      for (int c = 2; c < n; c++) for (int i : {0, c - 1, c}) out.insert(out.end(), ring[i], ring[i] + 6);
    }
    if (out.empty()) return 0;
    cut->vertexCount = cut->indexCount = out.size() / 6;
    cut->vertices = (float *)malloc(out.size() * 4);
    cut->indices = (uint32_t *)malloc(cut->indexCount * 4);
    if (!cut->vertices || !cut->indices) { dk_free(cut); return 4; }
    std::memcpy(cut->vertices, out.data(), out.size() * 4);
    std::iota(cut->indices, cut->indices + cut->indexCount, 0u);
    return 0;
  } catch (const std::bad_alloc &) { return 4; }
}

int dk_print_ready(dk_print *print) {
  float low = std::numeric_limits<float>::infinity(), high = -low;
  P2 lo{low, low}, hi{high, high};
  for (const Part &p : print->parts) for (size_t i = 0; i < p.v.size(); i += 6) {
    low = std::min(low, p.v[i + 1]);
    high = std::max(high, p.v[i + 1]);
    lo = {std::min(lo.x, p.v[i]), std::min(lo.z, p.v[i + 2])};
    hi = {std::max(hi.x, p.v[i]), std::max(hi.z, p.v[i + 2])};
  }
  if (!(high > low)) return 1;
  try {
    const int many = 100;
    std::vector<Paper> near;
    for (int i = 0; i < many; i++) {
      const float h = low + (high - low) * ((float)i + 0.5f) / (float)many;
      const std::vector<Cut> cuts = print->section(h);
      near.push_back(draw(cuts, h, std::max(hi.x - lo.x, hi.z - lo.z) / 220, {}));
      const Paper &p = near.back();
      float round = 0;
      for (const Cut &c : cuts) { const uint8_t v = p.outside(c); if (v == EMPTY || v == EDGE) round += length(c.b - c.a); }
      print->round.push_back(round);
      print->work.push_back((float)std::count_if(p.is.begin(), p.is.end(), [](uint8_t v) { return v == SOLID || v == UNSURE; }) * p.square * p.square);
    }
    print->near = std::move(near);
    return 0;
  } catch (const std::bad_alloc &) { return 4; }
}

int dk_print_work(const dk_print *print, float wide, size_t count, float *out) {
  if (!count || !(wide > 0) || print->work.empty()) return 1;
  double sum = 0;
  for (size_t i = 0; i < count; i++) {
    const size_t k = std::min(i * print->work.size() / count, print->work.size() - 1);
    sum += print->round[k] * 2 + print->work[k] * 0.12 / wide + wide * 60;   // two walls, a little fill, and the moves between
    out[i] = (float)sum;
  }
  for (size_t i = 0; i < count; i++) out[i] = (float)(out[i] / sum);
  return 0;
}

int dk_print_floor(const dk_print *print, float h, float wide, dk_mesh *out) {
  *out = dk_mesh{};
  if (!(wide > 0)) return 1;
  try {
    const Paper p = draw(print->section(h), h, wide * 0.6f, print->near);
    std::vector<float> v;
    for (long j = 0; j < p.nz; j++) for (long i = 0; i < p.nx; i++) {
      const long from = i;
      while (i < p.nx && p.is[(size_t)(j * p.nx + i)] == SOLID) i++;
      if (i == from) continue;
      const float a = p.x0 + (float)from * p.square, b = p.x0 + (float)i * p.square, z = p.z0 + (float)j * p.square, y = z + p.square;
      for (const P2 q : {P2{a, z}, P2{a, y}, P2{b, y}, P2{b, z}}) for (float f : {q.x, h, q.z, 0.0f, 1.0f, 0.0f}) v.push_back(f);
    }
    if (v.empty()) return 3;
    out->vertexCount = v.size() / 6;
    out->indexCount = out->vertexCount / 4 * 6;
    out->vertices = (float *)malloc(v.size() * 4);
    out->indices = (uint32_t *)malloc(out->indexCount * 4);
    if (!out->vertices || !out->indices) { dk_free(out); return 4; }
    std::memcpy(out->vertices, v.data(), v.size() * 4);
    uint32_t *q = out->indices;
    for (uint32_t i = 0; i < out->vertexCount; i += 4) for (uint32_t k : {0u, 1u, 2u, 0u, 2u, 3u}) *q++ = i + k;
    return 0;
  } catch (const std::bad_alloc &) { return 4; }
}

void dk_layer_free(dk_layer *l) { free(l->vertices); free(l->indices); free(l->path); *l = dk_layer{}; }

static int layer(const dk_print *print, float h, float tall, float wide, size_t most, dk_layer *out) {
  const float at = h - tall / 2, tol = wide * 0.06f;
  const std::vector<Cut> cuts = print->section(at);
  if (cuts.empty()) return 3;
  const float square = wide * 0.6f;
  const Paper in = draw(cuts, at, square, print->near), over = draw(print->section(at + tall * 3), at + tall * 3, square, print->near), under = draw(print->section(at - tall * 3), at - tall * 3, square, print->near);

  // the outline: not where there's more plastic the other side of it, so parts that run into each other print as one
  std::vector<Cut> edge;
  edge.reserve(cuts.size());
  for (const Cut &s : cuts) if (in.outside(s) != SOLID) edge.push_back(s);
  if (edge.empty()) return 3;
  std::vector<float> share(print->parts.size(), 0);
  for (const Cut &s : edge) share[s.part] += length(s.b - s.a);
  const uint8_t inside = (uint8_t)(std::max_element(share.begin(), share.end()) - share.begin());
  std::vector<Line> outline = chain(edge), walls[2], solid, fill;
  join(outline, wide * 0.5f);
  for (Line &l : outline) {
    simplify(l, tol);
    if (l.at.size() < 2) continue;
    const std::vector<P2> m = corners(l);
    for (int w = 0; w < 2; w++) {
      Line one;
      one.closed = l.closed;
      auto done = [&] { if (one.at.size() > 1) walls[w].push_back(std::move(one)); one = Line{}; };
      for (size_t i = 0; i < l.at.size(); i++) {
        const P2 p = l.at[i] - m[i] * (wide * (0.5f + (float)w));
        // the second wall only goes where there's room for it
        if (w && !in.in(l.at[i] - m[i] * (wide * 2))) { one.closed = false; done(); continue; }
        if (one.at.size()) one.part.push_back(l.part[i - 1]);
        one.at.push_back(p);
      }
      done();
    }
  }

  {
    // solid: anywhere that's bare three layers up or three layers down. Straight lines, corner to corner, the other way each time
    const float half = std::sqrt(0.5f), turn = (long)std::floor(h / tall + 0.5f) % 2 ? half : -half, step = in.square;
    auto real = [&](float x, float z) { return P2{half * x - turn * z, turn * x + half * z}; };
    P2 lo{std::numeric_limits<float>::infinity(), std::numeric_limits<float>::infinity()}, hi{-lo.x, -lo.z};
    for (const Cut &s : cuts) for (const P2 p : {s.a, s.b}) {
      const P2 q{half * p.x + turn * p.z, -turn * p.x + half * p.z};
      lo = {std::min(lo.x, q.x), std::min(lo.z, q.z)};
      hi = {std::max(hi.x, q.x), std::max(hi.z, q.z)};
    }
    bool flip = false;
    for (float z = lo.z + wide / 2; z < hi.z; z += wide) {
      float from = 0;
      bool on = false, any = false;
      for (float x = lo.x; x <= hi.x + step * 2; x += step) {
        const P2 p = real(x, z);
        const bool now = in.in(p) && !(over.in(p) && under.in(p));
        if (now && !on) from = x;
        if (on && !now && x - from > wide * 3.5f) {
          const float a = from + wide, b = x - step - wide;
          Line l;
          l.at = {real(flip ? b : a, z), real(flip ? a : b, z)};
          l.part.push_back(inside);
          solid.push_back(std::move(l));
          any = true;
        }
        on = now;
      }
      if (any) flip = !flip;
    }

    // gyroid, 8 %: where sin x cos y + sin y cos z + sin z cos x crosses nothing
    const float period = wide / (0.08f * 2.44f) * 6.2831853f, step = period / 12, turnBy = 6.2831853f / period;
    float x0 = std::numeric_limits<float>::infinity(), x1 = -x0;
    float z0 = x0, z1 = x1;
    for (const Cut &s : cuts) { x0 = std::min(x0, std::min(s.a.x, s.b.x)); x1 = std::max(x1, std::max(s.a.x, s.b.x)); z0 = std::min(z0, std::min(s.a.z, s.b.z)); z1 = std::max(z1, std::max(s.a.z, s.b.z)); }
    const long gx0 = (long)std::floor(x0 / step), gx1 = (long)std::ceil(x1 / step), gz0 = (long)std::floor(z0 / step), gz1 = (long)std::ceil(z1 / step);
    const size_t nx = (size_t)(gx1 - gx0 + 1), nz = (size_t)(gz1 - gz0 + 1);
    if (nx < 4000 && nz < 4000 && nx * nz < 600000) {
      std::vector<float> g(nx * nz);
      const float sy = std::sin(h * turnBy), cy = std::cos(h * turnBy);
      for (size_t j = 0; j < nz; j++) for (size_t i = 0; i < nx; i++) {
        const float x = (float)(gx0 + (long)i) * step * turnBy, z = (float)(gz0 + (long)j) * step * turnBy;
        g[j * nx + i] = std::sin(x) * cy + sy * std::cos(z) + std::sin(z) * std::cos(x) + 1e-5f;
      }
      std::vector<Cut> waves;
      auto on = [&](size_t i, size_t j, bool down) {   // the crossing between two corners of the grid, the same from both sides
        const float p = g[j * nx + i], q = down ? g[(j + 1) * nx + i] : g[j * nx + i + 1], k = p / (p - q);
        return P2{((float)(gx0 + (long)i) + (down ? 0 : k)) * step, ((float)(gz0 + (long)j) + (down ? k : 0)) * step};
      };
      for (size_t j = 0; j + 1 < nz; j++) for (size_t i = 0; i + 1 < nx; i++) {
        const bool q[4] = {g[j * nx + i] > 0, g[j * nx + i + 1] > 0, g[(j + 1) * nx + i + 1] > 0, g[(j + 1) * nx + i] > 0};
        P2 up[2], down[2];
        int u = 0, w = 0;
        for (int e = 0; e < 4; e++) {
          if (q[e] == q[(e + 1) % 4]) continue;
          const P2 p = e == 0 ? on(i, j, false) : e == 1 ? on(i + 1, j, true) : e == 2 ? on(i, j + 1, false) : on(i, j, true);
          if (q[e]) up[u++] = p; else down[w++] = p;
        }
        if (u == 1) waves.push_back({up[0], down[0], inside});
        if (u == 2) {   // a saddle: which way depends on its middle
          const bool mid = g[j * nx + i] + g[j * nx + i + 1] + g[(j + 1) * nx + i + 1] + g[(j + 1) * nx + i] > 0;
          for (int k = 0; k < 2; k++) waves.push_back({up[k], down[mid == q[0] ? k : (k + 1) % 2], inside});
        }
      }
      auto room = [&](P2 p) { return in.at(p) == SOLID && over.in(p) && under.in(p); };
      for (Line &l : chain(waves)) {
        Line one;
        auto done = [&] { if (one.at.size() > 1) fill.push_back(std::move(one)); one = Line{}; };
        bool was = false;
        for (size_t i = 0; i < l.at.size(); i++) {
          const bool now = room(l.at[i]);
          if (i && now != was) {   // up to the wall it runs into
            P2 yes = now ? l.at[i] : l.at[i - 1], no = now ? l.at[i - 1] : l.at[i];
            for (int k = 0; k < 6; k++) { const P2 m = (yes + no) * 0.5f; (room(m) ? yes : no) = m; }
            if (now) { one.at.push_back(yes); one.part.push_back(inside); } else { one.at.push_back(yes); one.part.push_back(inside); done(); }
          }
          if (now) { if (one.at.size() && !(one.part.size() == one.at.size())) one.part.push_back(inside); one.at.push_back(l.at[i]); }
          was = now;
        }
        done();
      }
    }
  }

  P2 from{0, 0};
  std::vector<const Line *> all;
  for (std::vector<Line> *g : {&walls[0], &walls[1], &solid, &fill}) { if (g != &solid) nearest(*g, from); for (const Line &l : *g) all.push_back(&l); }
  const size_t firstFill = all.size() - fill.size();
  size_t lines = 0, points = 0;
  for (const Line *l : all) {
    if (lines + l->at.size() > most) break;
    for (size_t i = 0; i + 1 < l->at.size(); i++) points += i == 0 || l->part[i] != l->part[i - 1] ? 2 : 1;
    lines += l->at.size() - 1;
  }
  if (!lines) return 3;
  out->vertices = (float *)malloc(points * 4 * 8 * sizeof(float));
  out->indices = (uint32_t *)malloc(lines * 18 * sizeof(uint32_t));
  out->path = (float *)malloc(lines * 6 * sizeof(float));
  if (!out->vertices || !out->indices || !out->path) { dk_layer_free(out); return 4; }
  float *v = out->vertices, *path = out->path, gone = 0;
  uint32_t *q = out->indices, next = 0;
  P2 was{0, 0};
  size_t left = lines;
  const float parts = (float)print->parts.size();
  for (size_t n = 0; n < all.size(); n++) {
    const Line *l = all[n];
    if (l->at.size() - 1 > left) break;
    left -= l->at.size() - 1;
    const std::vector<P2> m = corners(*l);
    // walls and solid lines are as high as the layer. The fill sits a hair lower, so where it runs under a wall the wall wins
    const float top = n >= firstFill ? h - tall * 0.12f : h;
    if (path != out->path) gone += length(l->at[0] - was) * 0.35f;   // it moves faster than it draws
    auto put = [&](size_t i, uint8_t part) {
      for (int k = 0; k < 4; k++) {   // left foot, left shoulder, right shoulder, right foot
        const float s = k < 2 ? -1 : 1, up = k == 1 || k == 2, r = up ? 0.3f : 0.5f;
        const P2 p = l->at[i] + m[i] * (s * r * wide);
        const float n = 1 / std::sqrt(std::max(dot(m[i], m[i]), 1e-6f)), lean = up ? 0.45f : 1, lift = up ? 0.893f : 0;
        for (float f : {p.x, up ? top : h - tall, p.z, m[i].x * n * s * lean, lift, m[i].z * n * s * lean, ((float)part + 0.5f) / parts, 0.5f}) *v++ = f;
      }
      next += 4;
    };
    for (size_t i = 0; i + 1 < l->at.size(); i++) {
      if (i == 0 || l->part[i] != l->part[i - 1]) put(i, l->part[i]);
      put(i + 1, l->part[i]);
      const uint32_t a = next - 8, b = next - 4;
      for (uint32_t k : {a + 2, b + 2, b + 1, a + 2, b + 1, a + 1, a + 3, b + 3, b + 2, a + 3, b + 2, a + 2, b, a, a + 1, b, a + 1, b + 1}) *q++ = k;
      const float go = length(l->at[i + 1] - l->at[i]);
      for (float f : {l->at[i].x, l->at[i].z, l->at[i + 1].x, l->at[i + 1].z, gone, gone + go}) *path++ = f;
      gone += go;
    }
    was = l->at.back();
  }
  out->vertexCount = next;
  out->indexCount = (size_t)(q - out->indices);
  out->lines = (size_t)(path - out->path) / 6;
  out->length = gone;
  out->walls = 0;
  for (const std::vector<Line> *g : {&walls[0], &walls[1]}) for (const Line &l : *g) out->walls += l.at.size() - 1;
  out->walls = std::min(out->walls, out->lines);
  return 0;
}

int dk_print_layer(const dk_print *print, float h, float tall, float wide, size_t most, dk_layer *out) {
  *out = dk_layer{};
  if (!(tall > 0) || !(wide > 0) || !most || most > UINT32_MAX / 32) return 1;
  try { return layer(print, h, tall, wide, most, out); } catch (const std::bad_alloc &) { dk_layer_free(out); return 4; }
}
