#include "DrakeyMesh.h"

#include <unordered_map>
#include <string>
#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <new>
#include <vector>

// ---- vertices: blocks of bytes, one column per byte of the vertex, as zigzag deltas in groups of 16 ----

static const uint8_t *group(const uint8_t *p, const uint8_t *end, uint8_t *out, int kind) {
  if (kind == 0) { memset(out, 0, 16); return p; }
  if (kind == 3) {
    if (end - p < 16) return nullptr;
    memcpy(out, p, 16);
    return p + 16;
  }
  const int bits = kind == 1 ? 2 : 4, packed = 2 * bits, sentinel = (1 << bits) - 1;
  if (end - p < packed) return nullptr;
  const uint8_t *more = p + packed;   // values too big for the packed bits follow in full
  for (int i = 0; i < 16; i++) {
    const int at = i * bits, v = (p[at >> 3] >> (8 - bits - (at & 7))) & sentinel;
    if (v == sentinel) {
      if (more >= end) return nullptr;
      out[i] = *more++;
    } else out[i] = (uint8_t)v;
  }
  return more;
}

int dk_vertices(uint8_t *out, size_t count, size_t stride, const uint8_t *src, size_t len) {
  if (!stride || stride > 256 || (stride & 3)) return 1;
  const size_t tail = std::max<size_t>(stride, 32);
  if (len < 1 + tail || src[0] != 0xa0) return 2;
  const uint8_t *p = src + 1, *end = src + len - tail;
  uint8_t last[256], column[256];
  memcpy(last, src + len - stride, stride);
  const size_t block = std::min<size_t>(256, (8192 / stride) & ~size_t(15));
  for (size_t done = 0; done < count; done += block) {
    const size_t n = std::min(block, count - done), groups = (n + 15) / 16, header = (groups + 3) / 4;
    for (size_t k = 0; k < stride; k++) {
      if ((size_t)(end - p) < header) return 3;
      const uint8_t *kinds = p;
      p += header;
      for (size_t g = 0; g < groups; g++) {
        p = group(p, end, column + g * 16, (kinds[g / 4] >> ((g % 4) * 2)) & 3);
        if (!p) return 4;
      }
      uint8_t v = last[k];
      uint8_t *o = out + done * stride + k;
      for (size_t i = 0; i < n; i++, o += stride) {
        const uint8_t d = column[i];
        v = (uint8_t)(v + ((d >> 1) ^ -(d & 1)));
        *o = v;
      }
      last[k] = v;
    }
  }
  return 0;
}

// ---- triangles: one code byte each, reusing recent edges and vertices ----

namespace {
struct Reader {
  const uint8_t *p, *end;
  uint32_t last = 0;
  bool bad = false;
  uint8_t byte() { if (p >= end) { bad = true; return 0; } return *p++; }
  uint32_t index() {
    uint32_t v = 0;
    for (int shift = 0; shift < 35; shift += 7) {
      const uint8_t b = byte();
      v |= (uint32_t)(b & 127) << shift;
      if (b < 128) break;
    }
    return last += (v >> 1) ^ (0u - (v & 1));
  }
};
struct Recent {
  uint32_t edge[16][2] = {}, vert[16] = {};
  unsigned e = 0, v = 0;
  void pushEdge(uint32_t a, uint32_t b) { edge[e & 15][0] = a; edge[e & 15][1] = b; e++; }
  void pushVert(uint32_t a) { vert[v & 15] = a; v++; }
};
}

int dk_triangles(uint32_t *out, size_t count, const uint8_t *src, size_t len) {
  if (count % 3) return 1;
  if (len < 1 + count / 3 + 16 || (src[0] & 0xf0) != 0xe0 || (src[0] & 15) > 1) return 2;
  const unsigned fecMax = (src[0] & 15) >= 1 ? 13 : 15;
  const uint8_t *code = src + 1, *table = src + len - 16;
  Reader r{src + 1 + count / 3, table};
  Recent m;
  uint32_t next = 0;
  for (size_t i = 0; i < count; i += 3) {
    const uint8_t t = *code++;
    uint32_t a, b, c;
    if (t < 0xf0) {
      const unsigned fe = t >> 4, fec = t & 15;
      a = m.edge[(m.e - 1 - fe) & 15][0];
      b = m.edge[(m.e - 1 - fe) & 15][1];
      if (fec < fecMax) {
        c = fec == 0 ? next++ : m.vert[(m.v - 1 - fec) & 15];
        if (fec == 0) m.pushVert(c);
      } else {
        c = fec != 15 ? (r.last += fec - (fec ^ 3)) : r.index();
        m.pushVert(c);
      }
      m.pushEdge(c, b);
      m.pushEdge(a, c);
    } else {
      const bool inTable = t < 0xfe;
      const uint8_t aux = inTable ? table[t & 15] : r.byte();
      const unsigned fea = t == 0xff ? 15 : 0, feb = aux >> 4, fec = aux & 15;
      if (!inTable && aux == 0) next = 0;
      // two passes, as the encoder numbers new vertices before it reads any written out in full
      a = fea == 0 ? next++ : 0;
      b = feb == 0 ? next++ : m.vert[(m.v - feb) & 15];
      c = fec == 0 ? next++ : m.vert[(m.v - fec) & 15];
      if (!inTable) {
        if (fea == 15) a = r.index();
        if (feb == 15) b = r.index();
        if (fec == 15) c = r.index();
      }
      m.pushVert(a);
      if (feb == 0 || (!inTable && feb == 15)) m.pushVert(b);
      if (fec == 0 || (!inTable && fec == 15)) m.pushVert(c);
      m.pushEdge(b, a);
      m.pushEdge(c, b);
      m.pushEdge(a, c);
    }
    out[i] = a; out[i + 1] = b; out[i + 2] = c;
  }
  return r.bad ? 3 : 0;
}

// ---- normals ----

namespace {
struct V3 { float x, y, z; };
inline float dot(const V3 &a, const V3 &b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline V3 unit(double x, double y, double z) {
  const double l = std::sqrt(x * x + y * y + z * z);
  return l > 0 ? V3{(float)(x / l), (float)(y / l), (float)(z / l)} : V3{0, 0, 0};
}
struct Facing { V3 n; float weight; uint32_t out; };
}

/// One number per position: the first vertex that's in the same place.
static std::vector<uint32_t> weld(const float *v, size_t stride, size_t count) {
  std::vector<uint32_t> same(count);
  size_t size = 16;
  while (size < count * 2) size *= 2;
  std::vector<uint32_t> slots(size, UINT32_MAX);
  for (size_t i = 0; i < count; i++) {
    const float p[3] = {v[i * stride] + 0.0f, v[i * stride + 1] + 0.0f, v[i * stride + 2] + 0.0f};   // -0 becomes 0
    uint32_t w[3];
    memcpy(w, p, 12);
    uint64_t h = (w[0] * 73856093ull) ^ (w[1] * 19349663ull) ^ (w[2] * 83492791ull);
    h ^= h >> 29; h *= 0xbf58476d1ce4e5b9ull; h ^= h >> 32;
    size_t s = h & (size - 1);
    while (slots[s] != UINT32_MAX && !(v[slots[s] * stride] == p[0] && v[slots[s] * stride + 1] == p[1] && v[slots[s] * stride + 2] == p[2])) s = (s + 1) & (size - 1);
    if (slots[s] == UINT32_MAX) slots[s] = (uint32_t)i;
    same[i] = slots[s];
  }
  return same;
}

static int crease(const float *xyz, size_t count, const uint32_t *idx, size_t n, float degrees, dk_mesh *out) {
  const float limit = std::cos(degrees * 3.14159265f / 180.0f);
  const std::vector<uint32_t> same = weld(xyz, 3, count);

  // each face's direction; faces with no area are left out
  std::vector<V3> normal;
  std::vector<uint32_t> corner;
  normal.reserve(n / 3);
  corner.reserve(n);
  for (size_t i = 0; i < n; i += 3) {
    if (idx[i] >= count || idx[i + 1] >= count || idx[i + 2] >= count) return 2;
    const uint32_t a = same[idx[i]], b = same[idx[i + 1]], c = same[idx[i + 2]];
    if (a == b || b == c || a == c) continue;
    const float *A = xyz + a * 3, *B = xyz + b * 3, *C = xyz + c * 3;
    const double ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const V3 f = unit(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    if (f.x == 0 && f.y == 0 && f.z == 0) continue;
    normal.push_back(f);
    corner.push_back(a); corner.push_back(b); corner.push_back(c);
  }
  if (corner.empty()) return 3;

  // the corners that meet at each position
  std::vector<uint32_t> start(count + 1, 0), meet(corner.size());
  for (uint32_t v : corner) start[v + 1]++;
  for (size_t i = 0; i < count; i++) start[i + 1] += start[i];
  {
    std::vector<uint32_t> at(start.begin(), start.end() - 1);
    for (size_t i = 0; i < corner.size(); i++) meet[at[corner[i]]++] = (uint32_t)i;
  }

  std::vector<float> verts;
  verts.reserve(count * 9);
  std::vector<uint32_t> index(corner.size());
  std::vector<Facing> faces;
  std::vector<uint32_t> which;
  for (size_t v = 0; v < count; v++) {
    const uint32_t from = start[v], to = start[v + 1];
    if (from == to) continue;
    faces.clear();
    which.clear();
    for (uint32_t i = from; i < to; i++) {
      const V3 &f = normal[meet[i] / 3];
      size_t k = 0;
      while (k < faces.size() && dot(faces[k].n, f) < 0.99999f) k++;
      if (k == faces.size()) faces.push_back({f, 0, 0});
      faces[k].weight += 1;
      which.push_back((uint32_t)k);
    }
    const size_t first = verts.size() / 6;
    for (Facing &f : faces) {
      double x = 0, y = 0, z = 0;
      for (const Facing &g : faces) if (&f == &g || dot(f.n, g.n) > limit) { x += g.n.x * g.weight; y += g.n.y * g.weight; z += g.n.z * g.weight; }
      V3 s = unit(x, y, z);
      if (s.x == 0 && s.y == 0 && s.z == 0) s = f.n;
      size_t o = first;
      for (; o < verts.size() / 6; o++) if (dot(s, V3{verts[o * 6 + 3], verts[o * 6 + 4], verts[o * 6 + 5]}) > 0.99999f) break;
      if (o == verts.size() / 6) verts.insert(verts.end(), {xyz[v * 3], xyz[v * 3 + 1], xyz[v * 3 + 2], s.x, s.y, s.z});
      f.out = (uint32_t)o;
    }
    for (uint32_t i = from; i < to; i++) index[meet[i]] = faces[which[i - from]].out;
  }

  out->vertices = (float *)malloc(verts.size() * sizeof(float));
  out->indices = (uint32_t *)malloc(index.size() * sizeof(uint32_t));
  if (!out->vertices || !out->indices) { dk_free(out); return 4; }
  memcpy(out->vertices, verts.data(), verts.size() * sizeof(float));
  memcpy(out->indices, index.data(), index.size() * sizeof(uint32_t));
  out->vertexCount = verts.size() / 6;
  out->indexCount = index.size();
  return 0;
}

int dk_crease(const float *xyz, size_t count, const uint32_t *indices, size_t indexCount, float degrees, dk_mesh *out) {
  *out = dk_mesh{};
  if (!count || count > UINT32_MAX / 2 || indexCount % 3 || indexCount > UINT32_MAX) return 1;
  try { return crease(xyz, count, indices, indexCount, degrees, out); } catch (const std::bad_alloc &) { return 4; }
}

void dk_free(dk_mesh *mesh) {
  free(mesh->vertices);
  free(mesh->indices);
  *mesh = dk_mesh{};
}

int dk_ray(const float *v, size_t vertexCount, const uint32_t *ix, size_t indexCount, const float o[3], const float d[3], float *t, float normal[3], uint32_t *which) {
  int hit = 0;
  for (size_t i = 0; i + 2 < indexCount; i += 3) {
    if (ix[i] >= vertexCount || ix[i + 1] >= vertexCount || ix[i + 2] >= vertexCount) continue;
    const float *a = v + ix[i] * (size_t)6, *b = v + ix[i + 1] * (size_t)6, *c = v + ix[i + 2] * (size_t)6;
    const float e1[3] = {b[0] - a[0], b[1] - a[1], b[2] - a[2]}, e2[3] = {c[0] - a[0], c[1] - a[1], c[2] - a[2]};
    const float p[3] = {d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]};
    const float det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (!(det > 1e-12f)) continue;   // from behind, or edge on
    const float s[3] = {o[0] - a[0], o[1] - a[1], o[2] - a[2]};
    const float u = s[0] * p[0] + s[1] * p[1] + s[2] * p[2];
    if (u < 0 || u > det) continue;
    const float q[3] = {s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]};
    const float w = d[0] * q[0] + d[1] * q[1] + d[2] * q[2];
    if (w < 0 || u + w > det) continue;
    const float far = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
    if (!(far > 0) || far >= *t) continue;
    const float n[3] = {e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]};
    const float l = sqrtf(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
    if (!(l > 0)) continue;
    *t = far;
    for (int k = 0; k < 3; k++) normal[k] = n[k] / l;
    *which = (uint32_t)(i / 3);
    hit = 1;
  }
  return hit;
}

size_t dk_face(const float *v, size_t vertexCount, const uint32_t *ix, size_t indexCount, uint32_t seed, uint32_t *out, size_t room, double *area) {
  *area = 0;
  if (!room || (size_t)seed * 3 + 2 >= indexCount) return 0;
  double low[3] = {1e30, 1e30, 1e30}, high[3] = {-1e30, -1e30, -1e30};
  for (size_t i = 0; i < vertexCount; i++) for (int k = 0; k < 3; k++) { const double x = v[i * 6 + k]; if (x < low[k]) low[k] = x; if (x > high[k]) high[k] = x; }
  const double near = 1e-4 * std::sqrt((high[0] - low[0]) * (high[0] - low[0]) + (high[1] - low[1]) * (high[1] - low[1]) + (high[2] - low[2]) * (high[2] - low[2]));
  struct Flat { double n[3], middle[3], big; };
  auto flat = [&](size_t t, Flat &f) {
    for (int k = 0; k < 3; k++) if (ix[t * 3 + k] >= vertexCount) return false;
    const float *a = v + ix[t * 3] * (size_t)6, *b = v + ix[t * 3 + 1] * (size_t)6, *c = v + ix[t * 3 + 2] * (size_t)6;
    double e[3], g[3];
    for (int k = 0; k < 3; k++) { e[k] = (double)b[k] - a[k]; g[k] = (double)c[k] - a[k]; f.middle[k] = ((double)a[k] + b[k] + c[k]) / 3; }
    f.n[0] = e[1] * g[2] - e[2] * g[1]; f.n[1] = e[2] * g[0] - e[0] * g[2]; f.n[2] = e[0] * g[1] - e[1] * g[0];
    const double l = std::sqrt(f.n[0] * f.n[0] + f.n[1] * f.n[1] + f.n[2] * f.n[2]);
    f.big = l / 2;
    if (!(l > 0)) return false;
    for (double &x : f.n) x /= l;
    return true;
  };
  Flat first;
  if (!flat(seed, first)) return 0;
  // the triangles in its plane, then which of them share an edge (corners are matched by where they are)
  std::vector<uint32_t> tri; std::vector<double> big;
  std::unordered_map<std::string, uint32_t> corner;
  std::unordered_map<uint64_t, std::vector<uint32_t>> edges;
  std::vector<uint64_t> sides;
  size_t start = 0;
  for (size_t t = 0; t * 3 + 2 < indexCount; t++) {
    Flat f;
    if (!flat(t, f)) continue;
    double dot = 0, off = 0;
    for (int k = 0; k < 3; k++) { dot += f.n[k] * first.n[k]; off += (f.middle[k] - first.middle[k]) * first.n[k]; }
    if (t != seed && !(dot > 0.9995 && std::fabs(off) < near)) continue;
    uint32_t id[3];
    for (int k = 0; k < 3; k++) {
      int64_t at[3];
      for (int j = 0; j < 3; j++) at[j] = std::llround((double)v[ix[t * 3 + k] * (size_t)6 + j] * 1000);
      id[k] = corner.emplace(std::string((const char *)at, sizeof at), (uint32_t)corner.size()).first->second;
    }
    if (t == seed) start = tri.size();
    for (int k = 0; k < 3; k++) {
      const uint64_t p = id[k], q = id[(k + 1) % 3], e = p < q ? p << 32 | q : q << 32 | p;
      edges[e].push_back((uint32_t)tri.size());
      sides.push_back(e);
    }
    tri.push_back((uint32_t)t); big.push_back(f.big);
  }
  std::vector<char> seen(tri.size(), 0);
  std::vector<uint32_t> next{(uint32_t)start};
  seen[start] = 1;
  size_t n = 0;
  while (!next.empty() && n < room) {
    const uint32_t t = next.back(); next.pop_back();
    out[n++] = tri[t]; *area += big[t];
    for (int k = 0; k < 3; k++) for (uint32_t u : edges[sides[t * 3 + k]]) if (!seen[u]) { seen[u] = 1; next.push_back(u); }
  }
  return n;
}

namespace {
/// one side of an edge: which vertex it runs to, the face, and whether the face goes round it from the lower vertex
struct Side { uint32_t other, face; bool up; };
struct Sharp { uint32_t from, to, left, right; float length; };   // left goes round it from -> to, right (usually) the other way
}

static int edges(const float *v, size_t count, const uint32_t *idx, size_t n, float degrees, float width, float out, size_t most, dk_mesh *strips) {
  const std::vector<uint32_t> same = weld(v, 6, count);
  const float limit = std::cos(degrees * 3.14159265f / 180.0f);
  std::vector<V3> normal(n / 3);
  std::vector<uint32_t> start(count + 1, 0);
  auto corner = [&](size_t i) { return same[idx[i]]; };
  auto at = [&](uint32_t i, int k) { return v[i * (size_t)6 + k]; };
  for (size_t i = 0; i < n; i += 3) {
    if (idx[i] >= count || idx[i + 1] >= count || idx[i + 2] >= count) return 2;
    const uint32_t a = corner(i), b = corner(i + 1), c = corner(i + 2);
    if (a == b || b == c || a == c) continue;
    const double ux = (double)at(b, 0) - at(a, 0), uy = (double)at(b, 1) - at(a, 1), uz = (double)at(b, 2) - at(a, 2);
    const double wx = (double)at(c, 0) - at(a, 0), wy = (double)at(c, 1) - at(a, 1), wz = (double)at(c, 2) - at(a, 2);
    const V3 f = unit(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx);
    normal[i / 3] = f;
    if (f.x == 0 && f.y == 0 && f.z == 0) continue;
    start[std::min(a, b) + 1]++; start[std::min(b, c) + 1]++; start[std::min(c, a) + 1]++;
  }
  // each edge under its lower vertex, so the two faces of an edge meet in one short list
  for (size_t i = 0; i < count; i++) start[i + 1] += start[i];
  std::vector<Side> sides(start[count]);
  {
    std::vector<uint32_t> next(start.begin(), start.end() - 1);
    for (size_t i = 0; i < n; i += 3) {
      const V3 &f = normal[i / 3];
      if (f.x == 0 && f.y == 0 && f.z == 0) continue;
      for (size_t e = 0; e < 3; e++) {
        const uint32_t a = corner(i + e), b = corner(i + (e + 1) % 3);
        sides[next[std::min(a, b)]++] = {std::max(a, b), (uint32_t)(i / 3), a < b};
      }
    }
  }
  std::vector<Sharp> sharp;
  for (size_t i = 0; i < count; i++) {
    const auto from = sides.begin() + start[i], to = sides.begin() + start[i + 1];
    std::stable_sort(from, to, [](const Side &a, const Side &b) { return a.other < b.other; });
    for (auto s = from; s != to; ++s) {
      const auto t = s + 1;
      if (t == to || t->other != s->other) continue;   // open, or the last of three
      if (dot(normal[s->face], normal[t->face]) < limit) {
        const float x = at(s->other, 0) - at((uint32_t)i, 0), y = at(s->other, 1) - at((uint32_t)i, 1), z = at(s->other, 2) - at((uint32_t)i, 2);
        const bool flip = !s->up;
        sharp.push_back({(uint32_t)i, s->other, flip ? t->face : s->face, flip ? s->face : t->face, std::sqrt(x * x + y * y + z * z)});
      }
      s = t;   // paired
    }
  }
  if (sharp.empty()) return 3;
  if (sharp.size() > most) {
    std::nth_element(sharp.begin(), sharp.begin() + (std::ptrdiff_t)most, sharp.end(), [](const Sharp &a, const Sharp &b) { return a.length > b.length; });
    sharp.resize(most);
  }
  strips->vertices = (float *)malloc(sharp.size() * 18 * sizeof(float));
  strips->indices = (uint32_t *)malloc(sharp.size() * 12 * sizeof(uint32_t));
  if (!strips->vertices || !strips->indices) { dk_free(strips); return 4; }
  float *p = strips->vertices;
  uint32_t *q = strips->indices, first = 0;
  for (const Sharp &e : sharp) {
    const float l = e.length > 0 ? e.length : 1;
    const V3 way = {(at(e.to, 0) - at(e.from, 0)) / l, (at(e.to, 1) - at(e.from, 1)) / l, (at(e.to, 2) - at(e.from, 2)) / l};
    const V3 &a = normal[e.left], &b = normal[e.right];
    auto put = [&](uint32_t i, float x, float y, float z) { *p++ = at(i, 0) + x; *p++ = at(i, 1) + y; *p++ = at(i, 2) + z; };
    // along the edge, lifted clear of both faces; then a little way in on each: left of the way it goes on one, right on the other
    const V3 in = {a.y * way.z - a.z * way.y, a.z * way.x - a.x * way.z, a.x * way.y - a.y * way.x};
    const V3 on = {way.y * b.z - way.z * b.y, way.z * b.x - way.x * b.z, way.x * b.y - way.y * b.x};
    for (uint32_t i : {e.from, e.to}) put(i, (a.x + b.x) * out, (a.y + b.y) * out, (a.z + b.z) * out);
    for (uint32_t i : {e.from, e.to}) put(i, a.x * out + in.x * width, a.y * out + in.y * width, a.z * out + in.z * width);
    for (uint32_t i : {e.from, e.to}) put(i, b.x * out + on.x * width, b.y * out + on.y * width, b.z * out + on.z * width);
    for (uint32_t i : {0u, 1u, 3u, 0u, 3u, 2u, 1u, 0u, 4u, 1u, 4u, 5u}) *q++ = first + i;
    first += 6;
  }
  strips->vertexCount = sharp.size() * 6;
  strips->indexCount = sharp.size() * 12;
  return 0;
}

int dk_edges(const float *vertices, size_t count, const uint32_t *indices, size_t indexCount, float degrees, float width, float out, size_t most, dk_mesh *strips) {
  *strips = dk_mesh{};
  if (!count || count > UINT32_MAX / 2 || indexCount % 3 || indexCount > UINT32_MAX || !most || most > UINT32_MAX / 12) return 1;
  try { return edges(vertices, count, indices, indexCount, degrees, width, out, most, strips); } catch (const std::bad_alloc &) { return 4; }
}
