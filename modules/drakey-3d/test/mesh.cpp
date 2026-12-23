// mesh v <count> <stride> | t <count> | c <vertices> <indices> <degrees> | r <vertices> <indices> <ox oy oz dx dy dz> | e <vertices> <indices> <degrees> <width> <out> <most>   : input on stdin, result on stdout (see mesh.test.mjs)
#include "../ios/DrakeyMesh.h"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <iterator>
#include <vector>
int main(int, char **a) {
  std::vector<uint8_t> in;
  for (int c; (c = getchar()) != EOF;) in.push_back((uint8_t)c);
  const size_t n = strtoull(a[2], nullptr, 10);
  int r = 9;
  if (*a[1] == 'v') { const size_t s = strtoull(a[3], nullptr, 10); std::vector<uint8_t> o(n * s); r = dk_vertices(o.data(), n, s, in.data(), in.size()); if (!r) fwrite(o.data(), 1, o.size(), stdout); }
  if (*a[1] == 't') { std::vector<uint32_t> o(n); r = dk_triangles(o.data(), n, in.data(), in.size()); if (!r) fwrite(o.data(), 4, o.size(), stdout); }
  if (*a[1] == 'c') {
    const size_t k = strtoull(a[3], nullptr, 10); dk_mesh m;
    r = dk_crease((const float *)in.data(), n, (const uint32_t *)(in.data() + n * 12), k, (float)atof(a[4]), &m);
    if (!r) { fwrite(m.vertices, 24, m.vertexCount, stdout); fwrite(m.indices, 4, m.indexCount, stdout); fprintf(stderr, "%zu %zu", m.vertexCount, m.indexCount); }
    dk_free(&m);
  }
  if (*a[1] == 'r') {   // vertices of 6 floats, then indices
    const size_t k = strtoull(a[3], nullptr, 10); float o[3], d[3], n3[3] = {0, 0, 0}, t = 1e9f; uint32_t which = 0; double area = 0;
    for (int i = 0; i < 3; i++) { o[i] = (float)atof(a[4 + i]); d[i] = (float)atof(a[7 + i]); }
    const int hit = dk_ray((const float *)in.data(), n, (const uint32_t *)(in.data() + n * 24), k, o, d, &t, n3, &which);
    std::vector<uint32_t> face(40000);
    const size_t many = hit ? dk_face((const float *)in.data(), n, (const uint32_t *)(in.data() + n * 24), k, which, face.data(), face.size(), &area) : 0;
    printf("%d %.5f %u %zu %.2f", hit, t, which, many, area);
    r = 0;
  }
  if (*a[1] == 'e') {   // vertices of 6 floats, then indices; degrees, width, out, most
    const size_t k = strtoull(a[3], nullptr, 10); dk_mesh m;
    r = dk_edges((const float *)in.data(), n, (const uint32_t *)(in.data() + n * 24), k, (float)atof(a[4]), (float)atof(a[5]), (float)atof(a[6]), strtoull(a[7], nullptr, 10), &m);
    if (!r) { fwrite(m.vertices, 12, m.vertexCount, stdout); fwrite(m.indices, 4, m.indexCount, stdout); fprintf(stderr, "%zu %zu", m.vertexCount, m.indexCount); }
    dk_free(&m);
  }
  if (*a[1] == 'p') {   // how it prints: file mm to print mm, a name for the drawings, then vertices and indices of each part
    const float real = (float)atof(a[2]), tall = 0.2f / real, wide = 0.42f / real;
    dk_print *p = dk_print_new();
    float low = 1e9f, high = -1e9f, x0 = 1e9f, x1 = -1e9f, z0 = 1e9f, z1 = -1e9f;
    size_t at = 0, parts = 0, triangles = 0;
    auto now = [] { return std::chrono::steady_clock::now(); };
    auto ms = [&](std::chrono::steady_clock::time_point t) { return std::chrono::duration<double, std::milli>(now() - t).count(); };
    auto bad = [&](const char *what, double v) { printf("FAIL %s %g\n", what, v); r = 1; };
    r = 0;
    auto t = now();
    for (int i = 4; a[i] && a[i + 1]; i += 2, parts++) {
      const size_t nv = strtoull(a[i], nullptr, 10), ni = strtoull(a[i + 1], nullptr, 10);
      const float *v = (const float *)(in.data() + at);
      if (dk_print_add(p, v, nv, (const uint32_t *)(in.data() + at + nv * 24), ni)) bad("add", (double)parts);
      for (size_t k = 0; k < nv; k++) { low = std::min(low, v[k * 6 + 1]); high = std::max(high, v[k * 6 + 1]); x0 = std::min(x0, v[k * 6]); x1 = std::max(x1, v[k * 6]); z0 = std::min(z0, v[k * 6 + 2]); z1 = std::max(z1, v[k * 6 + 2]); }
      at += nv * 24 + ni * 4;
      triangles += ni / 3;
    }
    printf("%zu triangles, %.0f mm tall: ready in %.0f ms;", triangles, (high - low) * real, ms(t));
    t = now();
    std::vector<float> work(200);
    if (dk_print_ready(p) || dk_print_work(p, wide, work.size(), work.data())) bad("work", 0);
    for (size_t i = 1; i < work.size(); i++) if (!(work[i] >= work[i - 1])) bad("work goes back", (double)i);
    if (std::abs(work.back() - 1) > 1e-3f) bad("work ends at", work.back());
    printf(" timed in %.0f ms\n", ms(t));
    for (float part : {0.0f, 0.02f, 0.2f, 0.45f, 0.7f, 0.95f, 1.0f}) {
      const float layer = std::max(1.0f, std::round((high - low) * part / tall)), h = low + layer * tall;
      t = now();
      size_t whole = 0, sum = 0;
      double up = 0;
      for (size_t n = 0; n < parts; n++) {
        dk_mesh cut;
        if (dk_print_upto(p, n, h, &whole, &cut)) bad("upto", part);
        for (size_t k = 0; k < cut.vertexCount; k++) if (!(cut.vertices[k * 6 + 1] <= h + 1e-3f)) { bad("cut above the layer", cut.vertices[k * 6 + 1] - h); break; }
        sum += whole / 3 + cut.indexCount / 3;
        dk_free(&cut);
      }
      up = ms(t); t = now();
      dk_mesh flat;
      const int f = dk_print_floor(p, h - tall, wide, &flat);
      const double floor = ms(t); t = now();
      dk_layer l;
      const int g = dk_print_layer(p, h, tall, wide, 200000, &l);
      const double took = ms(t);
      if (g && g != 3) bad("layer", g);
      if (f && f != 3) bad("floor", f);
      size_t out = 0;
      for (size_t k = 0; k < l.vertexCount; k++) {
        const float *v = l.vertices + k * 8;
        for (int c = 0; c < 8; c++) if (!std::isfinite(v[c])) { bad("not a number", c); k = l.vertexCount; break; }
        out += v[0] < x0 - wide * 1.5f || v[0] > x1 + wide * 1.5f || v[2] < z0 - wide * 1.5f || v[2] > z1 + wide * 1.5f;
      }
      if (out) bad("beads outside the model", (double)out);
      for (size_t k = 0; k < l.indexCount; k++) if (l.indices[k] >= l.vertexCount) { bad("index", (double)k); break; }
      if (l.indexCount != l.lines * 18) bad("indices", (double)l.indexCount);
      for (size_t k = 1; k < l.lines; k++) if (l.path[k * 6 + 4] < l.path[k * 6 - 1] - 1e-2f * l.length) { bad("path goes back", (double)k); break; }
      printf("  layer %.0f: %zu triangles under it (%.0f ms), %zu lines, %zu of them walls, %.1f m (%.0f ms), floor %zu (%.0f ms)\n", layer, sum, up, l.lines, l.walls, l.length * real / 1000, took, flat.indexCount / 3, floor);
      char name[300];
      snprintf(name, sizeof name, "%s-%02.0f.bin", a[3], part * 100);
      if (FILE *o = fopen(name, "wb")) { const uint32_t head[2] = {(uint32_t)l.lines, (uint32_t)l.walls}; fwrite(head, 4, 2, o); fwrite(&real, 4, 1, o); if (l.lines) fwrite(l.path, 24, l.lines, o); fclose(o); }
      dk_layer_free(&l);
      dk_free(&flat);
    }
    dk_print_free(p);
  }
  return r;
}
