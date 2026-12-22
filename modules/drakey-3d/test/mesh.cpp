// mesh v <count> <stride> | t <count> | c <vertices> <indices> <degrees> | r <vertices> <indices> <ox oy oz dx dy dz> | e <vertices> <indices> <degrees> <width> <out> <most>   : input on stdin, result on stdout (see mesh.test.mjs)
#include "../ios/DrakeyMesh.h"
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
  return r;
}
