// What Kotlin needs of the shared reader (../../../../ios/DrakeyMesh.h): opening a model file, its shapes, and their buffers for the graphics chip.
#include <jni.h>
#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <initializer_list>
#include <map>
#include <memory>
#include <new>
#include <vector>
#include "DrakeyMesh.h"

#define DK(type, name) extern "C" JNIEXPORT type JNICALL Java_uk_co_drakey_stage_Native_##name

namespace {

struct File {
  std::vector<uint8_t> bytes;
  size_t bin = 0;
  std::map<jint, std::vector<uint8_t>> points;
  std::map<jint, std::vector<uint32_t>> corners;
};

struct Shape {
  dk_mesh raw{};
  float low[3], high[3];
  ~Shape() { dk_free(&raw); }
};

uint32_t u32(const uint8_t *b) { return b[0] | b[1] << 8 | b[2] << 16 | uint32_t(b[3]) << 24; }

/// Which way a surface faces, as the turn that takes "up" to it: how Filament wants it (its TANGENTS), in 8 bytes.
void facing(const float n[3], int16_t out[4]) {
  float x = -n[1], y = n[0], w = 1 + n[2], l = std::sqrt(x * x + y * y + w * w);
  if (!(l > 1e-3f)) { x = 1; y = 0; w = 0; l = 1; }   // straight down
  out[0] = int16_t(std::lround(x / l * 32767));
  out[1] = int16_t(std::lround(y / l * 32767));
  out[2] = 0;
  out[3] = int16_t(std::max(std::lround(w / l * 32767), 1L));   // never 0: its sign says which way round the picture goes
}

/// Points for the graphics chip, 20 bytes each: where, and which way it faces. more: how many floats come after those in each, kept as they are.
uint8_t *packed(const float *v, size_t n, size_t more = 0) {
  const size_t in = 6 + more, wide = 20 + more * 4;
  auto *out = static_cast<uint8_t *>(malloc(n * wide));
  if (out) for (size_t i = 0; i < n; i++) {
    int16_t q[4];
    facing(v + i * in + 3, q);
    memcpy(out + i * wide, v + i * in, 12);
    memcpy(out + i * wide + 12, q, 8);
    memcpy(out + i * wide + 20, v + i * in + 6, more * 4);
  }
  return out;
}

jobject buffer(JNIEnv *env, void *data, size_t size) {
  if (!data) return nullptr;
  jobject b = env->NewDirectByteBuffer(data, jlong(size));
  if (!b) free(data);
  return b;
}

/// Several pieces of memory, for Kotlin to `free` one by one. Null, and all of them freed, if one's missing.
struct Memory { void *data; size_t size; };
jobjectArray buffers(JNIEnv *env, std::initializer_list<Memory> all) {
  bool ok = true;
  for (const Memory &m : all) ok = ok && m.data && m.size;
  jclass kind = ok ? env->FindClass("java/nio/ByteBuffer") : nullptr;
  jobjectArray out = kind ? env->NewObjectArray(jsize(all.size()), kind, nullptr) : nullptr;
  jsize n = 0;
  if (out) for (const Memory &m : all) {
    jobject b = env->NewDirectByteBuffer(m.data, jlong(m.size));
    if (!b) { out = nullptr; break; }
    env->SetObjectArrayElement(out, n++, b);
  }
  if (!out) for (const Memory &m : all) free(m.data);
  return out;
}

/// The site serves its files scrambled with the model's name (key: 32 bytes). False: it isn't one of them.
bool clear(JNIEnv *env, jbyteArray bytes, jbyteArray key, std::vector<uint8_t> &out) {
  const size_t size = size_t(env->GetArrayLength(bytes));
  if (size <= 28 || env->GetArrayLength(key) != 32) return false;
  try { out.resize(size); } catch (...) { return false; }
  uint8_t k[32];
  env->GetByteArrayRegion(key, 0, 32, reinterpret_cast<jbyte *>(k));
  env->GetByteArrayRegion(bytes, 0, jsize(size), reinterpret_cast<jbyte *>(out.data()));
  for (size_t i = 0; i < size; i++) out[i] ^= uint8_t(k[i & 31] ^ uint8_t(i * 131));
  return true;
}

/// Loose triangles (nine numbers each) as a film `out` clear of the model, 12 bytes a point. told: the box they fill, low then high, and the way most of them
/// face, or nothing when it's all ways.
jobject film(JNIEnv *env, const uint8_t *v, size_t n, float out, jfloatArray told) {
  auto *p = static_cast<float *>(malloc(n * 36));
  if (!p) return nullptr;
  float t[9] = {INFINITY, INFINITY, INFINITY, -INFINITY, -INFINITY, -INFINITY, 0, 0, 0};
  double way[3] = {}, total = 0;
  for (size_t i = 0; i < n; i++) {
    float c[9];
    memcpy(c, v + i * 36, 36);
    const float a[3] = {c[3] - c[0], c[4] - c[1], c[5] - c[2]}, b[3] = {c[6] - c[0], c[7] - c[1], c[8] - c[2]};
    const float x[3] = {a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]};
    const float l = std::sqrt(x[0] * x[0] + x[1] * x[1] + x[2] * x[2]);
    total += l;
    for (int k = 0; k < 3; k++) way[k] += x[k];
    for (int k = 0; k < 9; k++) {
      const float at = p[i * 9 + k] = c[k] + (l > 0 ? x[k % 3] / l * out : 0);
      t[k % 3] = std::min(t[k % 3], at);
      t[3 + k % 3] = std::max(t[3 + k % 3], at);
    }
  }
  const double l = std::sqrt(way[0] * way[0] + way[1] * way[1] + way[2] * way[2]);
  if (l > total * 0.2) for (int k = 0; k < 3; k++) t[6 + k] = float(way[k] / l);
  env->SetFloatArrayRegion(told, 0, 9, t);
  return buffer(env, p, n * 36);
}

}   // namespace

/// Opens a model file that's come off the network: undoes the scramble (key: 32 bytes) and finds its two halves. 0: it's damaged.
DK(jlong, open)(JNIEnv *env, jobject, jbyteArray bytes, jbyteArray key) {
  auto *f = new (std::nothrow) File;
  if (!f) return 0;
  if (!clear(env, bytes, key, f->bytes)) { delete f; return 0; }
  const uint8_t *b = f->bytes.data();
  const size_t size = f->bytes.size(), json = u32(b + 12);
  if (u32(b) != 0x46546C67 || json > size - 28) { delete f; return 0; }
  f->bin = 20 + json + 8;
  return reinterpret_cast<jlong>(f);
}

DK(jbyteArray, json)(JNIEnv *env, jobject, jlong file) {
  auto *f = reinterpret_cast<File *>(file);
  const jsize n = jsize(f->bin - 28);
  jbyteArray out = env->NewByteArray(n);
  if (out) env->SetByteArrayRegion(out, 0, n, reinterpret_cast<const jbyte *>(f->bytes.data() + 20));
  return out;
}

DK(void, close)(JNIEnv *, jobject, jlong file) { delete reinterpret_cast<File *>(file); }

/// One shape of it, put where `world` (4x4, down the columns) says and given normals. at: the points' view, where it starts, how long, how many,
/// how far apart, the first byte to use, how many to use, what they are; then the corners' view, where, how long, how many, the first, how many to use.
/// 0: damaged. -1: nothing with any area in it.
DK(jlong, part)(JNIEnv *env, jobject, jlong file, jintArray at, jfloatArray world, jfloat crease) {
  auto *f = reinterpret_cast<File *>(file);
  jint a[14];
  float w[16];
  if (env->GetArrayLength(at) != 14 || env->GetArrayLength(world) != 16) return 0;
  env->GetIntArrayRegion(at, 0, 14, a);
  env->GetFloatArrayRegion(world, 0, 16, w);
  for (jint v : a) if (v < 0) return 0;
  const size_t left = f->bytes.size() - f->bin;
  const size_t vAt = a[1], vLen = a[2], vCount = a[3], stride = a[4], first = a[5], count = a[6], iAt = a[9], iLen = a[10], iCount = a[11], iFirst = a[12], iUse = a[13];
  const bool wide = a[7] == 5126, sign = a[7] == 5122;
  if (!(wide || sign || a[7] == 5123) || !stride || !vCount || !count || !iCount || !iUse || vCount > 20000000 || iCount > 60000000) return 0;
  if (vLen > left || vAt > left - vLen || iLen > left || iAt > left - iLen) return 0;
  if (first % stride + (wide ? 12 : 6) > stride || first / stride + count > vCount || iFirst + iUse > iCount || iUse % 3) return 0;
  try {
    auto &points = f->points[a[0]];
    if (points.empty()) {
      points.resize(vCount * stride);
      if (dk_vertices(points.data(), vCount, stride, f->bytes.data() + f->bin + vAt, vLen)) { points.clear(); return 0; }
    }
    auto &corners = f->corners[a[8]];
    if (corners.empty()) {
      corners.resize(iCount);
      if (dk_triangles(corners.data(), iCount, f->bytes.data() + f->bin + iAt, iLen)) { corners.clear(); return 0; }
    }
    if (points.size() < vCount * stride || corners.size() < iCount) return 0;
    std::vector<float> xyz(count * 3);
    for (size_t i = 0; i < count; i++) {
      const uint8_t *p = points.data() + first + i * stride;
      float v[3];
      if (wide) memcpy(v, p, 12);
      else for (int c = 0; c < 3; c++) { uint16_t n; memcpy(&n, p + c * 2, 2); v[c] = sign ? float(int16_t(n)) : float(n); }
      for (int c = 0; c < 3; c++) xyz[i * 3 + c] = w[c] * v[0] + w[4 + c] * v[1] + w[8 + c] * v[2] + w[12 + c];
    }
    auto shape = std::unique_ptr<Shape>(new Shape);
    const int failed = dk_crease(xyz.data(), count, corners.data() + iFirst, iUse, crease, &shape->raw);
    if (failed == 3) return -1;
    if (failed || !shape->raw.vertexCount || !shape->raw.indexCount) return 0;
    for (int c = 0; c < 3; c++) { shape->low[c] = INFINITY; shape->high[c] = -INFINITY; }
    for (size_t i = 0; i < shape->raw.vertexCount; i++) for (int c = 0; c < 3; c++) {
      const float v = shape->raw.vertices[i * 6 + c];
      shape->low[c] = std::min(shape->low[c], v);
      shape->high[c] = std::max(shape->high[c], v);
    }
    return reinterpret_cast<jlong>(shape.release());
  } catch (...) { return 0; }
}

DK(void, drop)(JNIEnv *, jobject, jlong shape) { delete reinterpret_cast<Shape *>(shape); }

/// how many points and corners it has
DK(void, counts)(JNIEnv *env, jobject, jlong shape, jintArray out) {
  auto *s = reinterpret_cast<Shape *>(shape);
  const jint n[2] = {jint(s->raw.vertexCount), jint(s->raw.indexCount)};
  env->SetIntArrayRegion(out, 0, 2, n);
}

/// the box it fills: low x y z, high x y z
DK(void, box)(JNIEnv *env, jobject, jlong shape, jfloatArray out) {
  auto *s = reinterpret_cast<Shape *>(shape);
  env->SetFloatArrayRegion(out, 0, 3, s->low);
  env->SetFloatArrayRegion(out, 3, 3, s->high);
}

/// Its points for the graphics chip, 20 bytes each: where (3 floats), and which way it faces. Give it back to `free` when it's been taken.
DK(jobject, vertices)(JNIEnv *env, jobject, jlong shape) {
  auto *s = reinterpret_cast<Shape *>(shape);
  return buffer(env, packed(s->raw.vertices, s->raw.vertexCount), s->raw.vertexCount * 20);
}
/// The same for points made in Kotlin: where and which way, six numbers each.
DK(jobject, pack)(JNIEnv *env, jobject, jfloatArray points) {
  const jsize n = env->GetArrayLength(points) / 6;
  jfloat *v = env->GetFloatArrayElements(points, nullptr);
  if (!v) return nullptr;
  uint8_t *out = packed(v, size_t(n));
  env->ReleaseFloatArrayElements(points, v, JNI_ABORT);
  return buffer(env, out, size_t(n) * 20);
}

/// Its corners, 4 bytes each. This is the shape's own memory: don't drop the shape before the graphics chip has them, and don't `free` it.
DK(jobject, corners)(JNIEnv *env, jobject, jlong shape) {
  auto *s = reinterpret_cast<Shape *>(shape);
  return env->NewDirectByteBuffer(s->raw.indices, jlong(s->raw.indexCount * 4));
}

DK(void, free)(JNIEnv *env, jobject, jobject data) { free(env->GetDirectBufferAddress(data)); }

/// The first triangle a line meets. ray: from x y z, along x y z. out: how far, which way it faces. Returns which one, or -1.
DK(jint, ray)(JNIEnv *env, jobject, jlong shape, jfloatArray ray, jfloatArray out) {
  auto *s = reinterpret_cast<Shape *>(shape);
  float r[6], o[4];
  env->GetFloatArrayRegion(ray, 0, 6, r);
  env->GetFloatArrayRegion(out, 0, 4, o);
  uint32_t which = 0;
  if (dk_ray(s->raw.vertices, s->raw.vertexCount, s->raw.indices, s->raw.indexCount, r, r + 3, o, o + 1, &which) != 1) return -1;
  env->SetFloatArrayRegion(out, 0, 4, o);
  return jint(which);
}

/// The whole flat face round a triangle, as a film. told: as `film` has it, and then how big the face is.
DK(jobject, face)(JNIEnv *env, jobject, jlong shape, jint triangle, jfloat out, jfloatArray told) {
  const dk_mesh &m = reinterpret_cast<Shape *>(shape)->raw;
  try {
    std::vector<uint32_t> all(40000);
    double area = 0;
    const size_t n = dk_face(m.vertices, m.vertexCount, m.indices, m.indexCount, uint32_t(triangle), all.data(), all.size(), &area);
    if (!n) return nullptr;
    std::vector<float> loose(n * 9);
    for (size_t i = 0; i < n * 3; i++) memcpy(&loose[i * 3], m.vertices + m.indices[all[i / 3] * size_t(3) + i % 3] * size_t(6), 12);
    const float a = float(area);
    env->SetFloatArrayRegion(told, 9, 1, &a);
    return film(env, reinterpret_cast<uint8_t *>(loose.data()), n, out, told);
  } catch (...) { return nullptr; }
}

/// What a change to a design added (which: 0) or took away (1), as a film. Null: nothing, or it's damaged.
DK(jobject, change)(JNIEnv *env, jobject, jbyteArray bytes, jbyteArray key, jint which, jfloat out, jfloatArray told) {
  std::vector<uint8_t> b;
  if (!clear(env, bytes, key, b)) return nullptr;
  const size_t added = u32(b.data()), removed = u32(b.data() + 4), n = which ? removed : added;
  if (!n || added + removed > (b.size() - 8) / 36) return nullptr;
  return film(env, b.data() + 8 + (which ? added * 36 : 0), n, out, told);
}

/// Its sharp edges as thin strips (dk_edges): their points, 12 bytes each, and their corners. Null: it hasn't any.
DK(jobjectArray, edges)(JNIEnv *env, jobject, jlong shape, jfloat degrees, jfloat width, jfloat out, jint most) {
  const dk_mesh &m = reinterpret_cast<Shape *>(shape)->raw;
  dk_mesh s{};
  if (dk_edges(m.vertices, m.vertexCount, m.indices, m.indexCount, degrees, width, out, size_t(most), &s)) return nullptr;
  return buffers(env, {{s.vertices, s.vertexCount * 12}, {s.indices, s.indexCount * 4}});
}

// How it prints (../../../../ios/DrakeyPrint.cpp). A print is made once, off the main thread, and only asked one thing at a time.

/// These shapes as one print. It keeps its own copy of them. 0: it can't be printed.
DK(jlong, printNew)(JNIEnv *env, jobject, jlongArray shapes) {
  dk_print *print = dk_print_new();
  if (!print) return 0;
  std::vector<jlong> all(size_t(env->GetArrayLength(shapes)));
  env->GetLongArrayRegion(shapes, 0, jsize(all.size()), all.data());
  for (jlong s : all) {
    const dk_mesh &m = reinterpret_cast<Shape *>(s)->raw;
    if (dk_print_add(print, m.vertices, m.vertexCount, m.indices, m.indexCount)) { dk_print_free(print); return 0; }
  }
  if (dk_print_ready(print)) { dk_print_free(print); return 0; }
  return reinterpret_cast<jlong>(print);
}
DK(void, printFree)(JNIEnv *, jobject, jlong print) { dk_print_free(reinterpret_cast<dk_print *>(print)); }

/// A shape's corners again, the ones that are finished first first.
DK(jobject, printOrder)(JNIEnv *env, jobject, jlong print, jint part, jint count) {
  const uint32_t *order = dk_print_order(reinterpret_cast<dk_print *>(print), size_t(part));
  void *out = order ? malloc(size_t(count) * 4) : nullptr;
  if (out) memcpy(out, order, size_t(count) * 4);
  return buffer(env, out, size_t(count) * 4);
}

/// How much of the printing is done by each of `count` heights up it, 0 to 1.
DK(jfloatArray, printWork)(JNIEnv *env, jobject, jlong print, jfloat wide, jint count) {
  std::vector<float> all(static_cast<size_t>(count));
  if (dk_print_work(reinterpret_cast<dk_print *>(print), wide, all.size(), all.data())) return nullptr;
  jfloatArray out = env->NewFloatArray(count);
  if (out) env->SetFloatArrayRegion(out, 0, count, all.data());
  return out;
}

/// A shape once it's h high. whole: how many of its corners (printOrder) are all there; and the triangles that are cut off level at h, points and corners.
DK(jobjectArray, printUpto)(JNIEnv *env, jobject, jlong print, jint part, jfloat h, jintArray whole) {
  size_t n = 0;
  dk_mesh cut{};
  const bool ok = !dk_print_upto(reinterpret_cast<dk_print *>(print), size_t(part), h, &n, &cut);
  const jint all = ok ? jint(n) : 0;
  env->SetIntArrayRegion(whole, 0, 1, &all);
  if (!ok || !cut.indexCount) { dk_free(&cut); return nullptr; }
  uint8_t *points = packed(cut.vertices, cut.vertexCount);
  free(cut.vertices);
  return buffers(env, {{points, cut.vertexCount * 20}, {cut.indices, cut.indexCount * 4}});
}

/// The inside of it at h, filled in flat.
DK(jobjectArray, printFloor)(JNIEnv *env, jobject, jlong print, jfloat h, jfloat wide) {
  dk_mesh m{};
  if (dk_print_floor(reinterpret_cast<dk_print *>(print), h, wide, &m) || !m.indexCount) { dk_free(&m); return nullptr; }
  uint8_t *points = packed(m.vertices, m.vertexCount);
  free(m.vertices);
  return buffers(env, {{points, m.vertexCount * 20}, {m.indices, m.indexCount * 4}});
}

/// The lines of the layer whose top is at h: points (28 bytes, with which shape it is on the end), corners (18 a line), and the way the nozzle goes, six numbers a line:
/// from x z, to x z, how far it's been at the start and at the end of it. told: how many of the lines are walls, and how long it all is.
DK(jobjectArray, printLayer)(JNIEnv *env, jobject, jlong print, jfloat h, jfloat tall, jfloat wide, jint most, jfloatArray told) {
  dk_layer l{};
  if (dk_print_layer(reinterpret_cast<dk_print *>(print), h, tall, wide, size_t(most), &l) || !l.lines) { dk_layer_free(&l); return nullptr; }
  const float t[2] = {float(l.walls), l.length};
  env->SetFloatArrayRegion(told, 0, 2, t);
  uint8_t *points = packed(l.vertices, l.vertexCount, 2);
  free(l.vertices);
  return buffers(env, {{points, l.vertexCount * 28}, {l.indices, l.indexCount * 4}, {l.path, l.lines * 24}});
}

/// A piece of a room (Places/*.room) for the graphics chip: 28 bytes a point, where, which way it faces, and where on its picture.
/// turn: how far round it's stood; box: the box it fills, once turned, is added to this.
DK(jobject, room)(JNIEnv *env, jobject, jbyteArray file, jint at, jint count, jfloat turn, jfloatArray box) {
  const size_t n = size_t(count), size = size_t(env->GetArrayLength(file));
  if (at < 0 || count <= 0 || size_t(at) > size || n > (size - size_t(at)) / 32) return nullptr;
  auto *out = static_cast<uint8_t *>(malloc(n * 28));
  if (!out) return nullptr;
  std::vector<float> in(n * 8);
  env->GetByteArrayRegion(file, at, jsize(n * 32), reinterpret_cast<jbyte *>(in.data()));
  float b[6];
  env->GetFloatArrayRegion(box, 0, 6, b);
  const float c = std::cos(turn), s = std::sin(turn);
  for (size_t i = 0; i < n; i++) {
    const float *v = in.data() + i * 8, p[3] = {v[0] * c + v[2] * s, v[1], v[2] * c - v[0] * s};
    for (int k = 0; k < 3; k++) { b[k] = std::min(b[k], p[k]); b[3 + k] = std::max(b[3 + k], p[k]); }
    int16_t q[4];
    facing(v + 3, q);
    memcpy(out + i * 28, v, 12);
    memcpy(out + i * 28 + 12, q, 8);
    memcpy(out + i * 28 + 20, v + 6, 8);
  }
  env->SetFloatArrayRegion(box, 0, 6, b);
  return buffer(env, out, n * 28);
}
