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

/// The outline of a layer, sorted into rows, to ask what's inside it.
struct Rows {
  std::vector<Cut> cuts;
  std::vector<uint32_t> start, list;
  float low = 0, tall = 1;
  size_t rows = 1;

  explicit Rows(std::vector<Cut> c) : cuts(std::move(c)) {
    float hi = -std::numeric_limits<float>::infinity();
    low = -hi;
    for (const Cut &s : cuts) { low = std::min(low, std::min(s.a.z, s.b.z)); hi = std::max(hi, std::max(s.a.z, s.b.z)); }
    if (cuts.empty()) { low = 0; hi = 1; }
    rows = std::min<size_t>(std::max<size_t>(cuts.size() / 4, 16), 2048);
    tall = std::max((hi - low) / (float)rows, 1e-6f);
    start.assign(rows + 1, 0);
    for (const Cut &s : cuts) for (size_t r = row(std::min(s.a.z, s.b.z)), e = row(std::max(s.a.z, s.b.z)); r <= e; r++) start[r + 1]++;
    for (size_t r = 0; r < rows; r++) start[r + 1] += start[r];
    list.resize(start[rows]);
    std::vector<uint32_t> next(start.begin(), start.end() - 1);
    for (uint32_t i = 0; i < cuts.size(); i++)
      for (size_t r = row(std::min(cuts[i].a.z, cuts[i].b.z)), e = row(std::max(cuts[i].a.z, cuts[i].b.z)); r <= e; r++) list[next[r]++] = i;
  }
  size_t row(float z) const { return (size_t)std::min(std::max((z - low) / tall, 0.0f), (float)(rows - 1)); }

  /// How many times the outline goes round a point: more than none is inside.
  int round(P2 p) const {
    if (cuts.empty()) return 0;
    int w = 0;
    const size_t r = row(p.z);
    for (uint32_t i = start[r]; i < start[r + 1]; i++) {
      const Cut &s = cuts[list[i]];
      if ((s.a.z <= p.z) == (s.b.z <= p.z)) continue;
      if (s.a.x + (s.b.x - s.a.x) * ((p.z - s.a.z) / (s.b.z - s.a.z)) < p.x) w += s.b.z > s.a.z ? 1 : -1;
    }
    return w;
  }
  bool in(P2 p) const { return round(p) > 0; }

  /// The stretches of the line at z that are inside. False when the outline has a hole in it there.
  bool spans(float z, std::vector<std::pair<float, float>> &out, std::vector<std::pair<float, int>> &work) const {
    out.clear();
    work.clear();
    if (cuts.empty()) return true;
    const size_t r = row(z);
    for (uint32_t i = start[r]; i < start[r + 1]; i++) {
      const Cut &s = cuts[list[i]];
      if ((s.a.z <= z) == (s.b.z <= z)) continue;
      work.push_back({s.a.x + (s.b.x - s.a.x) * ((z - s.a.z) / (s.b.z - s.a.z)), s.b.z > s.a.z ? 1 : -1});
    }
    std::sort(work.begin(), work.end());
    int w = 0;
    float from = 0;
    for (const auto &[x, d] : work) {
      if (w <= 0 && w + d > 0) from = x;
      if (w > 0 && w + d <= 0 && x > from) out.push_back({from, x});
      w += d;
    }
    return w == 0;
  }
};

/// Stretches of a that aren't in b.
void less(const std::vector<std::pair<float, float>> &a, const std::vector<std::pair<float, float>> &b, std::vector<std::pair<float, float>> &out) {
  out.clear();
  for (auto [from, to] : a) {
    for (const auto &[x, y] : b) {
      if (y <= from || x >= to) continue;
      if (x > from) out.push_back({from, x});
      from = std::max(from, y);
      if (from >= to) break;
    }
    if (from < to) out.push_back({from, to});
  }
}
void both(const std::vector<std::pair<float, float>> &a, const std::vector<std::pair<float, float>> &b, std::vector<std::pair<float, float>> &out) {
  out.clear();
  for (const auto &[x, y] : a) for (const auto &[u, v] : b) if (std::max(x, u) < std::min(y, v)) out.push_back({std::max(x, u), std::min(y, v)});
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

int dk_print_floor(const dk_print *print, float h, float pitch, dk_mesh *out) {
  *out = dk_mesh{};
  if (!(pitch > 0)) return 1;
  try {
    const Rows in(print->section(h));
    if (in.cuts.empty()) return 3;
    const float deep = in.tall * (float)in.rows;
    const size_t rows = (size_t)std::min(std::max(std::ceil(deep / pitch), 1.0f), 1200.0f);
    const float step = deep / (float)rows;
    std::vector<std::pair<float, float>> s;
    std::vector<std::pair<float, int>> work;
    std::vector<float> v;
    for (size_t r = 0; r < rows; r++) {
      const float z = in.low + step * (float)r;
      if (!in.spans(z + step / 2, s, work)) continue;
      for (const auto &[a, b] : s) for (const auto &[x, y] : {P2{a, z}, P2{a, z + step}, P2{b, z + step}, P2{b, z}}) v.insert(v.end(), {x, h, y, 0, 1, 0});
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

int dk_print_work(const dk_print *print, float low, float high, float wide, size_t count, float *out) {
  if (!count || !(high > low) || !(wide > 0)) return 1;
  try {
    double sum = 0;
    for (size_t i = 0; i < count; i++) {
      double round = 0, area = 0;
      for (const Cut &c : print->section(low + (high - low) * ((float)i + 0.5f) / (float)count)) {
        round += length(c.b - c.a);
        area += ((double)c.b.x * c.a.z - (double)c.a.x * c.b.z) / 2;
      }
      sum += round * 2 + std::abs(area) * 0.12 / wide + wide * 60;   // two walls, a little fill, and the moves between
      out[i] = (float)sum;
    }
    for (size_t i = 0; i < count; i++) out[i] = (float)(out[i] / sum);
    return 0;
  } catch (const std::bad_alloc &) { return 4; }
}

void dk_layer_free(dk_layer *l) { free(l->vertices); free(l->indices); free(l->path); *l = dk_layer{}; }

static int layer(const dk_print *print, float h, float tall, float wide, size_t most, dk_layer *out) {
  const float at = h - tall / 2, tol = wide * 0.06f;
  const Rows in(print->section(at));
  if (in.cuts.empty()) return 3;
  const Rows over(print->section(at + tall * 3)), under(print->section(at - tall * 3));
  std::vector<std::pair<float, float>> a, b, c, d;
  std::vector<std::pair<float, int>> work;

  // a model with holes in its skin has no inside to speak of: then it's only its walls
  int torn = 0;
  for (int i = 0; i < 40; i++) torn += !in.spans(in.low + in.tall * (float)in.rows * ((float)i + 0.5f) / 40, a, work);
  const bool sound = torn < 8;

  // the outline: only where there's plastic one side and none on the other, so parts that run into each other print as one
  std::vector<Cut> edge;
  edge.reserve(in.cuts.size());
  for (const Cut &s : in.cuts) {
    const P2 mid = (s.a + s.b) * 0.5f, away = side(s.a, s.b) * (wide * 0.03f);
    if (!sound || (!in.in(mid + away) && in.in(mid - away))) edge.push_back(s);
  }
  std::vector<float> share(print->parts.size(), 0);
  for (const Cut &s : edge) share[s.part] += length(s.b - s.a);
  const uint8_t inside = (uint8_t)(std::max_element(share.begin(), share.end()) - share.begin());
  std::vector<Line> outline = chain(edge), walls[2], solid, fill;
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
        if (w && sound && !in.in(l.at[i] - m[i] * (wide * 2))) { one.closed = false; done(); continue; }
        if (w && !sound) break;
        if (one.at.size()) one.part.push_back(l.part[i - 1]);
        one.at.push_back(p);
      }
      done();
    }
  }

  if (sound) {
    // solid: anywhere that's bare three layers up or three layers down. Straight lines, corner to corner, the other way each time
    const float half = std::sqrt(0.5f), turn = (long)std::floor(h / tall + 0.5f) % 2 ? half : -half;
    auto spun = [&](const Rows &r) {
      std::vector<Cut> s = r.cuts;
      for (Cut &e : s) for (P2 *p : {&e.a, &e.b}) *p = {half * p->x + turn * p->z, -turn * p->x + half * p->z};
      return Rows(std::move(s));
    };
    const Rows si = spun(in), so = spun(over), su = spun(under);
    const float deep = si.tall * (float)si.rows, pitch = std::max(wide, deep / 1600);
    bool flip = false;
    for (float z = si.low + pitch / 2; z < si.low + deep; z += pitch) {
      if (!si.spans(z, a, work) || a.empty()) continue;
      if (so.spans(z, b, work) && su.spans(z, c, work)) { both(b, c, d); less(a, d, b); } else continue;
      for (auto [x, y] : b) {
        x += wide; y -= wide;
        if (y - x < wide * 1.5f) continue;
        Line l;
        for (const P2 p : {P2{flip ? y : x, z}, P2{flip ? x : y, z}}) l.at.push_back({half * p.x - turn * p.z, turn * p.x + half * p.z});
        l.part.push_back(inside);
        solid.push_back(std::move(l));
      }
      flip = !flip;
    }

    // gyroid, 8 %: where sin x cos y + sin y cos z + sin z cos x crosses nothing
    const float period = wide / (0.08f * 2.44f) * 6.2831853f, step = period / 12, turnBy = 6.2831853f / period;
    float x0 = std::numeric_limits<float>::infinity(), x1 = -x0;
    for (const Cut &s : in.cuts) { x0 = std::min(x0, std::min(s.a.x, s.b.x)); x1 = std::max(x1, std::max(s.a.x, s.b.x)); }
    const long gx0 = (long)std::floor(x0 / step), gx1 = (long)std::ceil(x1 / step), gz0 = (long)std::floor(in.low / step), gz1 = (long)std::ceil((in.low + in.tall * (float)in.rows) / step);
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
      auto room = [&](P2 p) { return in.in(p) && over.in(p) && under.in(p); };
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
