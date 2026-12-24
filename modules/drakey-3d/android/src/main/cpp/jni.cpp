// What Kotlin needs of the shared reader (../../../../ios/DrakeyMesh.h): opening a model file, its shapes, and their buffers for the graphics chip.
#include <jni.h>
#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <cstring>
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

jobject buffer(JNIEnv *env, void *data, size_t size) {
  if (!data) return nullptr;
  jobject b = env->NewDirectByteBuffer(data, jlong(size));
  if (!b) free(data);
  return b;
}

}   // namespace

/// Opens a model file that's come off the network: undoes the scramble (key: 32 bytes) and finds its two halves. 0: it's damaged.
DK(jlong, open)(JNIEnv *env, jobject, jbyteArray bytes, jbyteArray key) {
  const size_t size = size_t(env->GetArrayLength(bytes));
  if (size <= 28 || env->GetArrayLength(key) != 32) return 0;
  auto *f = new (std::nothrow) File;
  if (!f) return 0;
  try { f->bytes.resize(size); } catch (...) { delete f; return 0; }
  uint8_t k[32];
  env->GetByteArrayRegion(key, 0, 32, reinterpret_cast<jbyte *>(k));
  env->GetByteArrayRegion(bytes, 0, jsize(size), reinterpret_cast<jbyte *>(f->bytes.data()));
  for (size_t i = 0; i < size; i++) f->bytes[i] ^= uint8_t(k[i & 31] ^ uint8_t(i * 131));
  const uint8_t *b = f->bytes.data();
  const size_t json = u32(b + 12);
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
  const size_t n = s->raw.vertexCount;
  auto *out = static_cast<uint8_t *>(malloc(n * 20));
  if (!out) return nullptr;
  for (size_t i = 0; i < n; i++) {
    int16_t q[4];
    facing(s->raw.vertices + i * 6 + 3, q);
    memcpy(out + i * 20, s->raw.vertices + i * 6, 12);
    memcpy(out + i * 20 + 12, q, 8);
  }
  return buffer(env, out, n * 20);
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
