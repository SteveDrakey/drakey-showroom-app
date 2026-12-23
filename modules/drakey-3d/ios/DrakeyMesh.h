#pragma once
// Reads the meshes in the showroom's model files: EXT_meshopt_compression (vertex codec v0, triangle codec v0/v1), the way
// gltfpack writes them. Every read is bounds-checked: the files come off the network. All return 0 when it worked.
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

int dk_vertices(uint8_t *out, size_t count, size_t stride, const uint8_t *src, size_t len);
int dk_triangles(uint32_t *out, size_t count, const uint8_t *src, size_t len);

typedef struct {
  float *vertices;   // x y z nx ny nz
  size_t vertexCount;
  uint32_t *indices;
  size_t indexCount;
} dk_mesh;

/// The files carry no normals: edges sharper than `degrees` stay crisp, the rest are smoothed (the website does the same).
int dk_crease(const float *xyz, size_t count, const uint32_t *indices, size_t indexCount, float degrees, dk_mesh *out);
void dk_free(dk_mesh *mesh);

/// The first triangle a line meets. vertices: 6 floats each (dk_mesh). Fills how far along `dir` it is, the triangle's own
/// normal and which one it is, and returns 1; 0 when it misses. `t` comes in as the furthest to look.
int dk_ray(const float *vertices, size_t vertexCount, const uint32_t *indices, size_t indexCount, const float origin[3], const float dir[3], float *t, float normal[3], uint32_t *triangle);

/// The whole flat face round a triangle: every neighbour in the same plane, and theirs (the website's lightFace). Writes their
/// numbers to `out`, at most `room` of them, and how big the face is to `area`. Returns how many.
size_t dk_face(const float *vertices, size_t vertexCount, const uint32_t *indices, size_t indexCount, uint32_t triangle, uint32_t *out, size_t room, double *area);

/// The edges sharper than `degrees` (the website's featureLines) as thin strips folded over them, `width` wide on each face and `out`
/// clear of it. vertices comes back as 3 floats each, 6 to an edge. Past `most` edges, only the longest are kept.
int dk_edges(const float *vertices, size_t vertexCount, const uint32_t *indices, size_t indexCount, float degrees, float width, float out, size_t most, dk_mesh *strips);

/// How a model prints, worked out from its triangles (DrakeyPrint.cpp). Heights are up the file, y.
typedef struct dk_print dk_print;
dk_print *dk_print_new(void);
void dk_print_free(dk_print *print);
/// One colour's worth of it (vertices as in dk_mesh). They're numbered in the order they're added.
int dk_print_add(dk_print *print, const float *vertices, size_t vertexCount, const uint32_t *indices, size_t indexCount);
/// Once they're all in, and before the rest of these.
int dk_print_ready(dk_print *print);
/// The part's triangles again, sorted so the first ones are finished first.
const uint32_t *dk_print_order(const dk_print *print, size_t part);
/// What's there once it's `h` high: how many of those indices are whole, and the rest of its triangles cut off level at h.
int dk_print_upto(const dk_print *print, size_t part, float h, size_t *whole, dk_mesh *cut);
/// The inside of it at h, filled in flat, for lines `wide` across.
int dk_print_floor(const dk_print *print, float h, float wide, dk_mesh *out);
/// How much of the printing is done by each of `count` heights up it, 0 to 1.
int dk_print_work(const dk_print *print, float wide, size_t count, float *out);

typedef struct {
  float *vertices;   // x y z nx ny nz u v: u is the part, from 0 to 1 across them all
  size_t vertexCount;
  uint32_t *indices;   // 18 for each line, in the order they're drawn
  size_t indexCount;
  float *path;   // for each line: from x z, to x z, how far the nozzle's gone when it starts and when it ends
  size_t lines, walls;   // the first `walls` of them are walls
  float length;
} dk_layer;
/// The lines that make the layer whose top is at `h`, `tall` high and `wide` across. At most `most` of them. 3: nothing there.
int dk_print_layer(const dk_print *print, float h, float tall, float wide, size_t most, dk_layer *out);
void dk_layer_free(dk_layer *layer);

#ifdef __cplusplus
}
#endif
