"""Line a photo-trained Gaussian splat up with the Polycam scan, ready for the Walk view.

A capture app (Scaniverse, Polycam, Luma) writes its splat in its own frame: its own origin
and heading, often its own up axis, and in metres only if the phone had LiDAR. This script
finds the rotation, scale and offset that lay it on the scan mesh. It tries every up axis
and a turn every 10 degrees, then refines the best few by trimmed ICP with scale. It then
crops away what lies outside the garden (sky floaters, the neighbours) and writes a standard
3DGS .ply in scan coordinates, the frame scene.json and the Walk view use.

View-dependent colour (spherical harmonics beyond the base colour) is dropped: rotating it
properly is a lot of work for little gain outdoors in flat light, and it trebles the file.

    uv run --with numpy --with scipy --with pillow --with pygltflib \\
        python scripts/scan/align_splat.py scan/incoming.ply \\
        [--out scan/scan.ply] [--margin 1.0] [--max-height 12] [--fixed-scale]

For a splat of only part of the garden (one bed, from a LiDAR phone), add --part, and
--into scan/scan.splat to lay it into the whole-garden splat in place of what was there.

Check the printed fit error (a good fit is a few centimetres) and the overlay image it saves
beside the output: grey is the mesh, colour is the splat, seen from above.
"""
import argparse
import pathlib
import sys

import numpy as np
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from ortho import ROOT, load  # noqa: E402
from splat import sample  # noqa: E402

SH_C0 = 0.28209479177387814
PLY_TYPES = {
    "float": "<f4", "float32": "<f4", "double": "<f8", "float64": "<f8",
    "uchar": "u1", "uint8": "u1", "char": "i1", "int8": "i1",
    "short": "<i2", "int16": "<i2", "ushort": "<u2", "uint16": "<u2",
    "int": "<i4", "int32": "<i4", "uint": "<u4", "uint32": "<u4",
}
OUT_FIELDS = ["x", "y", "z", "nx", "ny", "nz", "f_dc_0", "f_dc_1", "f_dc_2", "opacity",
              "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]


# ---------- PLY ----------

def read_ply(path):
    """The vertex table of a binary little-endian 3DGS .ply, as a numpy structured array."""
    data = path.read_bytes()
    end = data.index(b"end_header\n") + len(b"end_header\n")
    header = data[:end].decode("ascii").splitlines()
    if "format binary_little_endian 1.0" not in header:
        raise SystemExit(f"{path}: only binary little-endian .ply is supported")
    fields, count, in_vertex = [], 0, False
    for line in header:
        parts = line.split()
        if parts[:2] == ["element", "vertex"]:
            count, in_vertex = int(parts[2]), True
        elif parts[:1] == ["element"]:
            in_vertex = False
        elif parts[:1] == ["property"] and in_vertex:
            if parts[1] == "list":
                raise SystemExit(f"{path}: list properties in the vertex element are not supported")
            fields.append((parts[2], PLY_TYPES[parts[1]]))
    names = {f for f, _ in fields}
    need = {"x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity",
            "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"}
    if not need <= names:
        raise SystemExit(f"{path}: not a 3DGS splat .ply (missing {sorted(need - names)})")
    return np.frombuffer(data, dtype=np.dtype(fields), count=count, offset=end)


def read_splat(path):
    """A plain .splat file (32 bytes a splat, as scripts/scan/splat.py writes) in 3DGS fields."""
    raw = np.fromfile(path, dtype=[("p", "<f4", 3), ("s", "<f4", 3), ("c", "u1", 4), ("q", "u1", 4)])
    v = np.zeros(len(raw), dtype=[(f, "<f4") for f in OUT_FIELDS])
    v["x"], v["y"], v["z"] = raw["p"].T
    c = raw["c"] / 255.0
    a = np.clip(c[:, 3], 1e-4, 1 - 1e-4)
    v["opacity"] = np.log(a / (1 - a))
    q = (raw["q"].astype(np.float32) - 128) / 128  # wxyz
    q /= np.linalg.norm(q, axis=1, keepdims=True).clip(1e-6)
    for k in range(3):
        v[f"scale_{k}"] = np.log(np.maximum(raw["s"][:, k], 1e-7))
        v[f"f_dc_{k}"] = (c[:, k] - 0.5) / SH_C0
    for k in range(4):
        v[f"rot_{k}"] = q[:, k]
    return v


def read_any(path):
    return read_splat(path) if path.suffix == ".splat" else read_ply(path)


def merge(base, part):
    """The part splat laid into a whole-garden one: where the part has solid splats (seen from
    above, 10 cm cells, one cell of slack), the base gives way."""
    p = positions(part)[1 / (1 + np.exp(-part["opacity"])) > 0.5]
    cells = set(map(tuple, np.floor(p[:, [0, 2]] / CELL).astype(int)))
    cells = {(i + di, j + dj) for i, j in cells for di in (-1, 0, 1) for dj in (-1, 0, 1)}
    b = np.floor(positions(base)[:, [0, 2]] / CELL).astype(int)
    drop = np.fromiter((c in cells for c in map(tuple, b)), bool, len(b))
    out = np.zeros(len(base) - drop.sum() + len(part), dtype=[(f, "<f4") for f in OUT_FIELDS])
    for f in OUT_FIELDS:
        out[f] = np.concatenate([base[f][~drop], part[f]]) if f in base.dtype.names and f in part.dtype.names else 0
    return out, int(drop.sum())


def write_ply(path, v):
    header = "ply\nformat binary_little_endian 1.0\n" f"element vertex {len(v)}\n"
    header += "".join(f"property float {f}\n" for f in OUT_FIELDS) + "end_header\n"
    out = np.zeros(len(v), dtype=[(f, "<f4") for f in OUT_FIELDS])
    for f in OUT_FIELDS:
        out[f] = v[f] if f in v.dtype.names else 0
    path.write_bytes(header.encode("ascii") + out.tobytes())


def positions(v):
    return np.column_stack([v["x"], v["y"], v["z"]]).astype(np.float64)


# ---------- fitting ----------

def umeyama(src, dst, scale=None):
    """Least-squares s, R, t with dst ~ s R src + t; s is fitted too unless given."""
    ms, md = src.mean(0), dst.mean(0)
    a, b = src - ms, dst - md
    u, d, vt = np.linalg.svd(b.T @ a / len(src))
    e = np.eye(3)
    if np.linalg.det(u) * np.linalg.det(vt) < 0:
        e[2, 2] = -1
    r = u @ e @ vt
    s = (d * np.diag(e)).sum() / a.var(0).sum() if scale is None else scale
    return s, r, md - s * r @ ms


def icp(src, tree, dst, s, r, t, iters, with_scale, keep=0.7, both=True):
    """Trimmed ICP, matching both ways: splat to mesh and mesh to splat. One way only rewards
    shrinking the splat onto a corner of the mesh once scale is free; the other way stops that.
    Each round fits only the closest share of each, so areas only one side has do not pull.
    both=False matches splat to mesh only, for a splat of part of the garden at a fixed scale."""
    probe = dst[np.linspace(0, len(dst) - 1, len(src)).astype(int)]
    for _ in range(iters):
        moved = s * src @ r.T + t
        d1, i1 = tree.query(moved, workers=-1)
        a = d1 <= np.quantile(d1, keep)
        if both:
            d2, i2 = cKDTree(moved).query(probe, workers=-1)
            b = d2 <= np.quantile(d2, keep)
            s, r, t = umeyama(np.vstack([src[a], src[i2[b]]]), np.vstack([dst[i1[a]], probe[b]]), None if with_scale else s)
        else:
            s, r, t = umeyama(src[a], dst[i1[a]], s)
    moved = s * src @ r.T + t
    d1, _ = tree.query(moved, workers=-1)
    n = int(len(d1) * keep)
    err = np.sort(d1)[:n].mean()
    if both:
        d2, _ = cKDTree(moved).query(probe, workers=-1)
        err = (err + np.sort(d2)[:n].mean()) / 2
    return s, r, t, float(err)


def up_candidates():
    """Rotations taking each of +-x, +-y, +-z to +y."""
    out = []
    for axis in np.vstack([np.eye(3), -np.eye(3)]):
        rot, _ = Rotation.align_vectors([[0, 1, 0]], [axis])
        out.append(rot.as_matrix())
    return out


def spread(p):
    c = np.median(p, 0)
    return np.median(np.linalg.norm(p - c, axis=1))


CELL = 0.1  # metres a height-map cell


def height_map(p, lo, shape):
    """Mean height per top-down cell, less the overall mean; empty cells are 0."""
    ij = np.floor((p[:, [0, 2]] - lo) / CELL).astype(int)
    ok = np.all((ij >= 0) & (ij < shape), axis=1)
    flat = ij[ok, 0] * shape[1] + ij[ok, 1]
    n = np.bincount(flat, minlength=shape[0] * shape[1])
    h = np.bincount(flat, p[ok, 1], minlength=shape[0] * shape[1])
    full = n > 0
    h[full] /= n[full]
    h[full] -= h[full].mean()
    return h.reshape(shape), full.reshape(shape)


def place(src, dst_map, dst_lo, shape, s, r):
    """The best top-down offset for the splat turned and scaled by s, r, by cross-correlating
    height maps. Returns (score, t): beds, walls and the shed decide it, not the flat ground."""
    p = s * src @ r.T
    lo = np.median(p, 0)[[0, 2]] - np.array(shape) * CELL / 2
    h, full = height_map(p, lo, shape)
    a, b = np.fft.rfft2(dst_map), np.fft.rfft2(h)
    c = np.fft.irfft2(a * np.conj(b), s=shape)
    norm = np.sqrt((dst_map**2).sum() * (h**2).sum()) or 1.0
    i, j = np.unravel_index(np.argmax(c), shape)
    di = i - shape[0] if i > shape[0] // 2 else i  # wrap to signed shifts
    dj = j - shape[1] if j > shape[1] // 2 else j
    shift = dst_lo - lo + np.array([di, dj]) * CELL
    return c[i, j] / norm, shift


def mesh_map(dst, full=False):
    pad = 1.6  # room for the splat to sit anywhere over the mesh
    dlo = dst[:, [0, 2]].min(0)
    span = (dst[:, [0, 2]].max(0) - dlo) * pad
    shape = tuple(int(x) for x in np.ceil(span / CELL))
    dst_lo = dlo - (span / pad) * (pad - 1) / 2
    h, f = height_map(dst, dst_lo, shape)
    return (h, f, dst_lo, shape) if full else (h, dst_lo, shape)


def drop_onto(p, dst):
    """The height that sets points p onto the mesh beneath them: the median gap."""
    d, i = cKDTree(dst[:, [0, 2]]).query(p[:, [0, 2]], workers=-1)
    near = d < CELL
    return np.median(dst[i[near], 1] - p[near, 1]) if near.any() else 0.0


def fit_offset_scale(src, dst, s, r, rng):
    """Search scale and a little heading by height-map correlation."""
    dst_map, dst_lo, shape = mesh_map(dst)
    best = (-np.inf, s, r, None)
    # Coarse: +-25% scale in 1.5% steps and +-3 deg; then fine: +-2% in 0.25% steps, +-0.75 deg.
    for span, steps, degs in ((1.25, 31, (-3, -1.5, 0, 1.5, 3)), (1.02, 17, (-0.75, 0, 0.75))):
        s0, r0 = best[1], best[2]
        for f in np.exp(np.linspace(-np.log(span), np.log(span), steps)):
            for deg in degs:
                r1 = Rotation.from_euler("y", deg, degrees=True).as_matrix() @ r0
                score, shift = place(src, dst_map, dst_lo, shape, s0 * f, r1)
                if score > best[0]:
                    best = (score, s0 * f, r1, shift)
    _, s, r, shift = best
    p = s * src @ r.T
    p[:, [0, 2]] += shift
    return s, r, np.array([shift[0], drop_onto(p, dst), shift[1]])


def place_part(src, dst_map, dst_full, dst_lo, shape, r, top=5):
    """Like place, for a splat of only part of the garden: compares heights only where the
    splat has any, fitting the height offset too, so a tall shed elsewhere cannot win. Returns
    the top few top-down offsets, best first: one bed can look much like the next."""
    p = src @ r.T
    lo = np.median(p, 0)[[0, 2]] - np.array(shape) * CELL / 2
    h, m = height_map(p, lo, shape)
    m, f = m.astype(float), dst_full.astype(float)
    d = np.where(dst_full, dst_map, 0.0)
    fft, conj = np.fft.rfft2, lambda a: np.conj(np.fft.rfft2(a))

    def corr(a, b):
        return np.fft.irfft2(fft(a) * b, s=shape)

    cm, ch, ch2 = conj(m), conj(h), conj(h * h)
    n = corr(f, cm)  # cells both have
    s1, s2, s3 = corr(d, cm), corr(d * d, cm), corr(d, ch)
    sh, sh2 = corr(f, ch), corr(f, ch2)
    resid = s2 - 2 * s3 + sh2 - (s1 - sh) ** 2 / np.maximum(n, 1)
    score = np.where(n >= 0.8 * m.sum(), -resid / np.maximum(n, 1), -np.inf)
    out = []
    for k in np.argsort(score, axis=None)[::-1][:top]:
        i, j = np.unravel_index(k, shape)
        di = i - shape[0] if i > shape[0] // 2 else i
        dj = j - shape[1] if j > shape[1] // 2 else j
        out.append(dst_lo - lo + np.array([di, dj]) * CELL)
    return out


def fit_part(src, dst, rng):
    """For a splat of part of the garden from a LiDAR phone: already in metres with gravity
    up, so only the heading and offset are unknown. Every 5 degrees, the height maps place
    it; one-way ICP then scores and polishes each, and the best wins."""
    tree = cKDTree(dst)
    dst_map, dst_full, dst_lo, shape = mesh_map(dst, full=True)
    coarse = src[rng.choice(len(src), min(3000, len(src)), replace=False)]
    tries = []
    for deg in range(0, 360, 5):
        r = Rotation.from_euler("y", deg, degrees=True).as_matrix()
        for shift in place_part(src, dst_map, dst_full, dst_lo, shape, r):
            p = src @ r.T
            p[:, [0, 2]] += shift
            t = np.array([shift[0], drop_onto(p, dst), shift[1]])
            tries.append(icp(coarse, tree, dst, 1.0, r, t, 10, False, both=False))
    tries.sort(key=lambda x: x[3])
    fine = src[rng.choice(len(src), min(60000, len(src)), replace=False)]
    done = sorted((icp(fine, tree, dst, s, r, t, 40, False, both=False) for s, r, t, _ in tries[:6]),
                  key=lambda x: x[3])
    # A flat, plain patch fits many places about equally well. How much worse the best coarse
    # try more than a metre from the winner's spot fits says how sure the winner is: a ratio,
    # or None if no try landed elsewhere.
    c = np.median(src, 0)
    win = done[0][1] @ c + done[0][2]
    elsewhere = [e for _, r, t, e in tries if np.linalg.norm(r @ c + t - win) > 1.0]
    near = [e for _, r, t, e in tries if np.linalg.norm(r @ c + t - win) <= 1.0]
    rival = min(elsewhere) / min(near) if elsewhere and near else None
    return (*done[0], rival)


def fit(src, dst, fixed_scale, rng):
    tree = cKDTree(dst)
    coarse = src[rng.choice(len(src), min(3000, len(src)), replace=False)]
    s0 = 1.0 if fixed_scale else spread(dst) / spread(src)
    scales = [1.0] if fixed_scale else sorted({1.0, s0})
    tries = []
    for up in up_candidates():
        for deg in range(0, 360, 10):
            r = Rotation.from_euler("y", deg, degrees=True).as_matrix() @ up
            for s in scales:
                t = np.median(dst, 0) - s * r @ np.median(src, 0)
                tries.append(icp(coarse, tree, dst, s, r, t, 6, not fixed_scale))
    tries.sort(key=lambda x: x[3])
    fine = src[rng.choice(len(src), min(60000, len(src)), replace=False)]
    s, r, t, _ = min((icp(fine, tree, dst, s, r, t, 40, not fixed_scale) for s, r, t, _ in tries[:4]),
                     key=lambda x: x[3])
    # ICP has the up axis and heading about right; flat ground lets it slide and mis-scale, so
    # offset and scale come from the height maps, and ICP only polishes from there.
    if not fixed_scale:
        s, r, t = fit_offset_scale(src, dst, s, r, rng)
    return icp(fine, tree, dst, s, r, t, 30, False)


# ---------- output ----------

def transform(v, s, r, t):
    out = np.zeros(len(v), dtype=[(f, "<f4") for f in OUT_FIELDS])
    p = s * positions(v) @ r.T + t
    out["x"], out["y"], out["z"] = p.T
    for f in ("f_dc_0", "f_dc_1", "f_dc_2", "opacity"):
        out[f] = v[f]
    for k in range(3):
        out[f"scale_{k}"] = v[f"scale_{k}"] + np.log(s)  # scales are stored as logs
    q = np.column_stack([v["rot_1"], v["rot_2"], v["rot_3"], v["rot_0"]]).astype(np.float64)  # wxyz -> xyzw
    q /= np.linalg.norm(q, axis=1, keepdims=True).clip(1e-12)
    q = (Rotation.from_matrix(r) * Rotation.from_quat(q)).as_quat()
    out["rot_0"], out["rot_1"], out["rot_2"], out["rot_3"] = q[:, 3], q[:, 0], q[:, 1], q[:, 2]
    return out


def crop(v, mesh, margin, max_height):
    """Keeps splats over the scanned ground (within margin, seen from above) and below max_height
    above the scan's highest point, so trees over the beds stay and the sky and street go."""
    p = positions(v)
    d, _ = cKDTree(mesh[:, [0, 2]]).query(p[:, [0, 2]], workers=-1)
    keep = (d <= margin) & (p[:, 1] <= mesh[:, 1].max() + max_height) & (p[:, 1] >= mesh[:, 1].min() - margin)
    return v[keep]


def overlay(path, v, mesh, px=0.02):
    from PIL import Image

    lo = mesh[:, [0, 2]].min(0) - 1
    hi = mesh[:, [0, 2]].max(0) + 1
    w, h = ((hi - lo) / px).astype(int) + 1
    img = np.full((h, w, 3), 255, np.uint8)
    mx, mz = ((mesh[:, [0, 2]] - lo) / px).astype(int).T
    img[mz, mx] = 150
    p = positions(v)
    o = 1 / (1 + np.exp(-v["opacity"]))
    sel = (o > 0.5) & np.all((p[:, [0, 2]] >= lo) & (p[:, [0, 2]] < hi), axis=1)
    sx, sz = ((p[sel][:, [0, 2]] - lo) / px).astype(int).T
    rgb = np.column_stack([v["f_dc_0"], v["f_dc_1"], v["f_dc_2"]])[sel] * SH_C0 + 0.5
    # Only every other pixel row, so the mesh still shows through the splat.
    keep = sz % 2 == 0
    img[sz[keep], sx[keep]] = np.clip(rgb[keep] * 255, 0, 255).astype(np.uint8)
    Image.fromarray(img).save(path)


def mesh_points(glb, rng):
    parts = [sample(pos, uv, tri, tex, 0.05, rng) for pos, uv, tri, tex in load(glb)]
    return np.concatenate([x[0] for x in parts])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ply", type=pathlib.Path)
    ap.add_argument("--glb", default=ROOT / "scan/original/11_5_2026.glb", type=pathlib.Path)
    ap.add_argument("--out", default=ROOT / "scan/scan.ply", type=pathlib.Path)
    ap.add_argument("--margin", default=1.0, type=float, help="metres past the scan's edge to keep")
    ap.add_argument("--max-height", default=12.0, type=float, help="metres above the scan's top to keep")
    ap.add_argument("--fixed-scale", action="store_true", help="the splat is already in metres (LiDAR phone)")
    ap.add_argument("--part", action="store_true",
                    help="the splat covers only part of the garden; it must be in metres with y up (LiDAR phone)")
    ap.add_argument("--into", type=pathlib.Path,
                    help="with --part: a whole-garden splat (.splat or .ply) to lay the part into")
    args = ap.parse_args()

    rng = np.random.default_rng(3)
    v = read_ply(args.ply)
    print(f"{len(v):,} splats in {args.ply}")
    mesh = mesh_points(args.glb, rng)
    # Fit on solid splats only: faint ones are mostly floaters.
    solid = positions(v)[1 / (1 + np.exp(-v["opacity"])) > 0.5]
    rival = None
    if args.part:
        s, r, t, err, rival = fit_part(solid, mesh, rng)
    else:
        s, r, t, err = fit(solid, mesh, args.fixed_scale, rng)
    out = crop(transform(v, s, r, t), mesh, args.margin, args.max_height)
    if args.into:
        out, dropped = merge(read_any(args.into), out)
        print(f"laid into {args.into}, replacing {dropped:,} of its splats")
    write_ply(args.out, out)
    ypr = Rotation.from_matrix(r).as_euler("YXZ", degrees=True)
    print(f"scale {s:.4f}, turn y/x/z {ypr.round(1)} deg, offset {t.round(3)} m")
    print(f"fit error {err * 100:.1f} cm (mean over the closest 70% of points)")
    print(f"{len(out):,} splats kept -> {args.out} ({args.out.stat().st_size / 1e6:.0f} MB)")
    if err > 0.10:
        print("WARNING: fit error over 10 cm; check the overlay before using this splat")
    if rival is not None:
        print(f"best placement elsewhere fits {rival:.2f}x worse")
        if rival < 1.25:
            print("WARNING: another placement fits almost as well, so this one is a guess. A flat, "
                  "plain patch can't be placed by shape: capture more of its surroundings")
    png = args.out.with_suffix(".overlay.png")
    overlay(png, out, mesh)
    print(f"overlay -> {png}")


if __name__ == "__main__":
    main()
