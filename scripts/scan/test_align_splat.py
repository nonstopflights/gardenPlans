"""Checks align_splat.py: scrambles a mesh-made splat by a known turn, tilt, scale and offset,
adds floaters, and expects the fit to undo it.

    uv run --with numpy --with scipy --with pillow --with pygltflib --with pytest \\
        pytest scripts/scan/test_align_splat.py -q
"""
import pathlib
import sys

import numpy as np
from scipy.spatial.transform import Rotation

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import align_splat as al  # noqa: E402
from ortho import ROOT  # noqa: E402

GLB = ROOT / "scan/original/11_5_2026.glb"


def fake_splats(p, rng):
    v = np.zeros(len(p), dtype=[(f, "<f4") for f in al.OUT_FIELDS])
    v["x"], v["y"], v["z"] = p.T
    v["f_dc_0"] = v["f_dc_1"] = v["f_dc_2"] = 0.3
    v["opacity"] = 4.0
    for k, s in enumerate(rng.uniform(-5, -3, (3, len(p)))):
        v[f"scale_{k}"] = s
    q = Rotation.random(len(p), random_state=7).as_quat()
    v["rot_0"], v["rot_1"], v["rot_2"], v["rot_3"] = q[:, 3], q[:, 0], q[:, 1], q[:, 2]
    return v


def covariance(v):
    q = np.column_stack([v["rot_1"], v["rot_2"], v["rot_3"], v["rot_0"]])
    r = Rotation.from_quat(q).as_matrix()
    s = np.exp(np.column_stack([v["scale_0"], v["scale_1"], v["scale_2"]]))
    return np.einsum("nij,nj,nkj->nik", r, s**2, r)


def test_transform_moves_shapes_with_the_points():
    rng = np.random.default_rng(1)
    v = fake_splats(rng.normal(size=(50, 3)), rng)
    s, r, t = 1.7, Rotation.from_euler("yxz", [40, 70, -20], degrees=True).as_matrix(), np.array([1, 2, 3])
    out = al.transform(v, s, r, t)
    assert np.allclose(al.positions(out), s * al.positions(v) @ r.T + t, atol=1e-4)
    want = s**2 * np.einsum("ij,njk,lk->nil", r, covariance(v), r)
    assert np.allclose(covariance(out), want, rtol=1e-3, atol=1e-9)


def test_fit_undoes_a_scramble(tmp_path):
    rng = np.random.default_rng(2)
    mesh = al.mesh_points(GLB, rng)
    garden = mesh[rng.choice(len(mesh), 150000, replace=False)]
    # The capture app's frame: z up (as COLMAP-style tools write), turned 117 deg, 0.8 scale, moved.
    true_r = Rotation.from_euler("x", 90, degrees=True).as_matrix() @ Rotation.from_euler("y", 117, degrees=True).as_matrix()
    true_s, true_t = 0.8, np.array([5.0, -2.0, 30.0])
    app = true_s * garden @ true_r.T + true_t
    # Plus sky floaters and a stretch of street the scan never saw.
    lo, hi = app.min(0), app.max(0)
    junk = rng.uniform(lo - 10, hi + 10, (15000, 3))
    v = fake_splats(np.vstack([app, junk]), rng)
    ply = tmp_path / "incoming.ply"
    al.write_ply(ply, v)

    back = al.read_ply(ply)
    s, r, t, err = al.fit(al.positions(back), mesh, False, rng)
    # Expect the inverse of the scramble.
    assert abs(s - 1 / true_s) < 0.01
    assert np.degrees(np.arccos(np.clip((np.trace(r @ true_r) - 1) / 2, -1, 1))) < 1.0
    # Where each garden point lands against where it belongs. The fake splat is mesh samples
    # about 5 cm apart, so a few centimetres is as close as point matching can get.
    miss = np.linalg.norm(s * app @ r.T + t - garden, axis=1)
    assert miss.mean() < 0.05 and miss.max() < 0.12
    assert err < 0.05

    out = al.crop(al.transform(back, s, r, t), mesh, 1.0, 12.0)
    assert len(app) * 0.95 < len(out) < len(app) + 0.2 * len(junk)


def test_fit_part_finds_one_bed(tmp_path):
    rng = np.random.default_rng(4)
    mesh = al.mesh_points(GLB, rng)
    # A 4 m square of the garden around its busiest spot, as a LiDAR phone would hand it over:
    # metres and y up, but its own heading and origin.
    c = np.median(mesh, 0)
    part = mesh[np.all(np.abs(mesh[:, [0, 2]] - c[[0, 2]]) < 2.0, axis=1)]
    part = part[rng.choice(len(part), min(40000, len(part)), replace=False)]
    true_r = Rotation.from_euler("y", 211, degrees=True).as_matrix()
    true_t = np.array([-3.0, 1.2, 7.5])
    app = part @ true_r.T + true_t

    s, r, t, err, rival = al.fit_part(app, mesh, rng)
    miss = np.linalg.norm(app @ r.T + t - part, axis=1)
    assert s == 1.0
    assert miss.mean() < 0.05, miss.mean()
    assert err < 0.03
    # This patch has beds and paths in it, so nowhere else should come close.
    assert rival is None or rival > 1.25, rival


def test_merge_replaces_only_under_the_part():
    rng = np.random.default_rng(5)
    base = fake_splats(np.column_stack([rng.uniform(0, 10, 5000), np.zeros(5000), rng.uniform(0, 10, 5000)]), rng)
    part = fake_splats(np.column_stack([rng.uniform(2, 4, 800), np.zeros(800), rng.uniform(2, 4, 800)]), rng)
    out, dropped = al.merge(base, part)
    bp = al.positions(base)
    under = np.all((bp[:, [0, 2]] > 2.2) & (bp[:, [0, 2]] < 3.8), axis=1)
    far = np.any((bp[:, [0, 2]] < 1.7) | (bp[:, [0, 2]] > 4.3), axis=1)
    assert dropped >= under.sum()
    assert len(out) == len(base) - dropped + len(part)
    kept = {tuple(p) for p in al.positions(out).round(5)}
    assert all(tuple(p) in kept for p in bp[far].round(5))
    assert not any(tuple(p) in kept for p in bp[under].round(5))


def test_read_splat_round_trips_positions_and_shapes(tmp_path):
    rec = np.zeros(2, dtype=[("p", "<f4", 3), ("s", "<f4", 3), ("c", "u1", 4), ("q", "u1", 4)])
    rec["p"] = [[1, 2, 3], [4, 5, 6]]
    rec["s"] = [[0.1, 0.2, 0.01], [0.3, 0.3, 0.3]]
    rec["c"] = [[255, 0, 128, 255], [0, 255, 0, 128]]
    rec["q"] = [[255, 128, 128, 128], [128, 255, 128, 128]]
    f = tmp_path / "t.splat"
    rec.tofile(f)
    v = al.read_splat(f)
    assert np.allclose(al.positions(v), rec["p"])
    assert np.allclose(np.exp(v["scale_0"]), [0.1, 0.3], rtol=1e-5)
    assert np.allclose(v["f_dc_0"][0] * al.SH_C0 + 0.5, 1.0)
    assert abs(1 / (1 + np.exp(-v["opacity"][1])) - 128 / 255) < 1e-3
    assert np.allclose([v["rot_0"][0], v["rot_1"][1]], 1.0, atol=0.01)
