"""The soft light in the rooms, worked out once: python softbox.py (needs numpy).
The iPhone makes it from a picture of a pale room with a window (StageView.swift, softbox) and works out the rest itself. Filament wants that done:
the same picture blurred for duller and duller surfaces (softbox.sky: 6 faces of 64, 32, 16, 8 and 4 squares, one grey byte each, sRGB),
and the light it throws on a matt surface facing any way (nine numbers, printed: paste them into Studio.kt)."""
import os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
linear = lambda s: np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)
srgb = lambda l: np.where(l <= 0.0031308, l * 12.92, 1.055 * np.clip(l, 1e-9, None) ** (1 / 2.4) - 0.055)


def look(d):
    """how bright it is that way. The middle of the picture is ahead (-z), its right half to the right"""
    u, v = np.arctan2(d[..., 0], -d[..., 2]) / (2 * np.pi) + 0.5, np.arccos(np.clip(d[..., 1], -1, 1)) / np.pi
    wall = np.interp(v, [0, 0.5, 1], [0.55, 0.9, 0.5])
    window = (u * 512 >= 330) & (u * 512 < 390) & (v * 256 >= 60) & (v * 256 < 140)
    return linear(np.where(window, 1.0, wall))


def face(k, n):
    c = (np.arange(n) + 0.5) / n * 2 - 1
    x, y = np.meshgrid(c, -c)
    o = np.ones_like(x)
    d = np.stack([(o, y, -x), (-o, y, x), (x, o, -y), (x, -o, y), (x, y, o), (-x, y, -o)][k], -1)
    return d / np.linalg.norm(d, axis=-1, keepdims=True)


def blurred(n, dull, count=2048):
    """what a surface facing n reflects, looked at straight on (GGX)"""
    if dull == 0:
        return look(n)
    a2 = dull ** 4
    i = np.arange(count)
    turn = 2 * np.pi * ((i * 0.6180339887) % 1)
    e = (i + 0.5) / count
    cos = np.sqrt((1 - e) / (1 + (a2 - 1) * e))
    sin = np.sqrt(1 - cos ** 2)
    up = np.where(np.abs(n[..., 2:3]) < 0.99, [0, 0, 1.0], [1.0, 0, 0])
    t = np.cross(up, n)
    t /= np.linalg.norm(t, axis=-1, keepdims=True)
    b = np.cross(n, t)
    total, weight = 0, 0
    for c, s, r in zip(cos, sin, turn):
        h = t * (s * np.cos(r)) + b * (s * np.sin(r)) + n * c
        l = h * 2 * c - n
        w = 2 * c * c - 1   # n.l
        if w > 0:
            total, weight = total + look(l) * w, weight + w
    return total / weight


out = b''
for level in range(5):
    size, dull = 64 >> level, 1 - np.sqrt(1 - level / 4)   # as Filament picks between them: level = 4 r (2 - r)
    for k in range(6):
        out += np.uint8(np.round(np.clip(srgb(blurred(face(k, size), dull)), 0, 1) * 255)).tobytes()
open(os.path.join(HERE, '../src/main/assets/drakey3d/softbox.sky'), 'wb').write(out)

# the light a matt surface gets, over pi, as the nine terms Filament adds up
rng = np.random.default_rng(1)
way = rng.normal(size=(400, 3)); way /= np.linalg.norm(way, axis=1, keepdims=True)
v, u = np.meshgrid((np.arange(128) + 0.5) / 128 * np.pi, (np.arange(256) + 0.5) / 256 * 2 * np.pi, indexing='ij')
d = np.stack([np.sin(v) * np.sin(u), np.cos(v), -np.sin(v) * np.cos(u)], -1).reshape(-1, 3)
size = (np.sin(v) * np.pi / 128 * 2 * np.pi / 256).reshape(-1)
light = look(d) * size
got = np.array([(np.clip(d @ n, 0, None) * light).sum() / np.pi for n in way])
x, y, z = way.T
terms = np.stack([np.ones(400), y, z, x, x * y, y * z, 3 * z * z - 1, z * x, x * x - y * y], 1)
nine = np.linalg.lstsq(terms, got, rcond=None)[0]
print(len(out), 'bytes; nine:', ', '.join(f'{n:.4f}f' for n in nine), '; worst miss', np.abs(terms @ nine - got).max())
