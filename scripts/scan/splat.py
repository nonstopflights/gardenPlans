"""Turn the Polycam mesh into a Gaussian splat file, to test the Walk view's splat layer.

This does NOT add realism: every splat is a flat disc lying on the mesh surface, coloured from
the texture, so it looks like the mesh. It exists so the splat pipeline (loading, alignment,
live shadows on top, time-of-day tint) can be tried before a real photo-trained splat exists.
A real capture (Polycam / Scaniverse / Luma "Gaussian splat" export, .ply) replaces it.

Output is the plain .splat format (32 bytes a splat: xyz f32, scale xyz f32, RGBA u8,
quaternion wxyz u8), in scan coordinates, the same frame as scene.json, so the Walk view can
turn it -43 degrees like the mesh.

    uv run --with numpy --with pillow --with pygltflib \\
        python scripts/scan/splat.py [--glb scan/original/11_5_2026.glb] \\
        [--spacing 0.025] [--out scan/scan.splat]
"""
import argparse
import pathlib
import sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from ortho import ROOT, load  # noqa: E402

# The two scan glitches the Walk view drops (scene.ts GLITCH), scan x/z metres.
GLITCH = [(-10.4, 7.8, 2.4, -0.8), (9.8, 16.3, 1.9, -99.0)]


def bilinear(tex, uv):
    h, w, _ = tex.shape
    x = np.clip(uv[:, 0] * w - 0.5, 0, w - 1.001)
    y = np.clip(uv[:, 1] * h - 0.5, 0, h - 1.001)
    x0, y0 = x.astype(np.int64), y.astype(np.int64)
    fx, fy = (x - x0)[:, None], (y - y0)[:, None]
    t = tex.astype(np.float32)
    top = t[y0, x0] * (1 - fx) + t[y0, x0 + 1] * fx
    bot = t[y0 + 1, x0] * (1 - fx) + t[y0 + 1, x0 + 1] * fx
    return top * (1 - fy) + bot * fy


def quat_z_to(n):
    """Quaternions (w, x, y, z) turning +z onto each unit normal."""
    z = np.array([0.0, 0.0, 1.0])
    axis = np.cross(np.broadcast_to(z, n.shape), n)
    w = 1.0 + n[:, 2]
    q = np.column_stack([w, axis])
    flip = w < 1e-6  # normal is -z: half turn about x
    q[flip] = [0.0, 1.0, 0.0, 0.0]
    return q / np.linalg.norm(q, axis=1, keepdims=True)


def sample(pos, uv, tri, tex, spacing, rng):
    a, b, c = pos[tri[:, 0]], pos[tri[:, 1]], pos[tri[:, 2]]
    cen = (a + b + c) / 3
    keep = np.ones(len(tri), bool)
    for gx, gz, r, ymin in GLITCH:
        keep &= ~((np.hypot(cen[:, 0] - gx, cen[:, 2] - gz) < r) & (cen[:, 1] > ymin))
    tri, a, b, c = tri[keep], a[keep], b[keep], c[keep]
    cross = np.cross(b - a, c - a)
    area = np.linalg.norm(cross, axis=1) / 2
    ok = area > 1e-10
    tri, a, b, c, cross, area = tri[ok], a[ok], b[ok], c[ok], cross[ok], area[ok]
    normal = cross / (2 * area)[:, None]

    # Points per triangle: expected area / spacing^2, rounded stochastically so small faces still get some.
    want = area / spacing**2
    count = np.floor(want + rng.random(len(want))).astype(np.int64)
    face = np.repeat(np.arange(len(tri)), count)
    r1, r2 = rng.random(len(face)), rng.random(len(face))
    s = np.sqrt(r1)
    wa, wb, wc = 1 - s, s * (1 - r2), s * r2
    p = a[face] * wa[:, None] + b[face] * wb[:, None] + c[face] * wc[:, None]
    t = tri[face]
    st = uv[t[:, 0]] * wa[:, None] + uv[t[:, 1]] * wb[:, None] + uv[t[:, 2]] * wc[:, None]
    rgb = bilinear(tex, st)
    return p, normal[face], rgb


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--glb", default=ROOT / "scan/original/11_5_2026.glb", type=pathlib.Path)
    ap.add_argument("--spacing", default=0.025, type=float, help="mean distance between splats, metres")
    ap.add_argument("--out", default=ROOT / "scan/scan.splat", type=pathlib.Path)
    args = ap.parse_args()

    rng = np.random.default_rng(7)
    parts = [sample(pos, uv, tri, tex, args.spacing, rng) for pos, uv, tri, tex in load(args.glb)]
    p = np.concatenate([x[0] for x in parts]).astype(np.float32)
    n = np.concatenate([x[1] for x in parts])
    rgb = np.concatenate([x[2] for x in parts])

    # Discs a little wider than the spacing so neighbours overlap with no gaps; nearly flat.
    r = args.spacing * 0.75
    scale = np.tile(np.array([r, r, r * 0.08], np.float32), (len(p), 1))
    q = quat_z_to(n)
    rec = np.zeros(len(p), dtype=[("p", "<f4", 3), ("s", "<f4", 3), ("c", "u1", 4), ("q", "u1", 4)])
    rec["p"] = p
    rec["s"] = scale
    rec["c"][:, :3] = np.clip(np.round(rgb), 0, 255)
    rec["c"][:, 3] = 255
    rec["q"] = np.clip(np.round(q * 128 + 128), 0, 255)
    args.out.write_bytes(rec.tobytes())
    print(f"{len(p):,} splats -> {args.out} ({args.out.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
