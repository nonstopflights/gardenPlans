"""Turn a Polycam raw-data export (the keyframes/ folder: photos, posed cameras, LiDAR depth)
into a Nerfstudio-format dataset that a splat trainer such as Brush can train on.

Polycam's camera poses are already solved and in metres with gravity up (ARKit's frame), so
no COLMAP run is needed. The trainer also gets a starting point cloud, made by lifting each
photo's confident LiDAR depth into 3D and colouring it from the photo: with few photos, a
good start matters more than anything else.

    uv run --with numpy --with pillow python scripts/scan/polycam_to_nerfstudio.py \\
        ~/Downloads/capture.zip scan/train [--every 2]

Then train, for example:

    brush_app scan/train --total-steps 15000 --export-path scan/train --export-name splat.ply
"""
import argparse
import json
import pathlib
import shutil
import tempfile
import zipfile

import numpy as np
from PIL import Image

CONF_KEEP = 2  # ARKit depth confidence: 0 low, 1 medium, 2 high


def find_keyframes(src, tmp):
    if src.suffix == ".zip":
        with zipfile.ZipFile(src) as z:
            z.extractall(tmp)
        src = pathlib.Path(tmp)
    hits = [p for p in [src, *src.rglob("keyframes")] if (p / "cameras").is_dir() and (p / "images").is_dir()]
    if not hits:
        raise SystemExit(f"{src}: no keyframes/ folder with cameras/ and images/ inside")
    return hits[0]


def camera_to_world(cam):
    """Polycam's t_ij is the 3x4 camera-to-world matrix in ARKit's (OpenGL) camera convention,
    x right, y up, looking down -z: the same convention Nerfstudio uses."""
    m = np.eye(4)
    for i in range(3):
        for j in range(4):
            m[i, j] = cam[f"t_{i}{j}"]
    return m


def lift(depth_png, conf_png, image, cam, c2w, every):
    """Confident LiDAR depth pixels as coloured world points."""
    d = np.asarray(Image.open(depth_png), dtype=np.float64) / 1000.0  # millimetres
    keep = d > 0
    if conf_png.exists():
        keep &= np.asarray(Image.open(conf_png)) >= CONF_KEEP
    h, w = d.shape
    sx, sy = cam["width"] / w, cam["height"] / h
    v, u = np.nonzero(keep[::every, ::every])
    v, u = v * every, u * every
    z = d[v, u]
    # Pixel centres in photo coordinates, then the camera frame (OpenCV), then OpenGL.
    pu, pv = (u + 0.5) * sx, (v + 0.5) * sy
    x = (pu - cam["cx"]) / cam["fx"] * z
    y = (pv - cam["cy"]) / cam["fy"] * z
    p = np.column_stack([x, -y, -z, np.ones_like(z)]) @ c2w.T
    rgb = np.asarray(image)[np.clip(pv.astype(int), 0, cam["height"] - 1), np.clip(pu.astype(int), 0, cam["width"] - 1)]
    return p[:, :3], rgb


def write_points(path, p, rgb):
    header = (f"ply\nformat binary_little_endian 1.0\nelement vertex {len(p)}\n"
              "property float x\nproperty float y\nproperty float z\n"
              "property uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n")
    out = np.zeros(len(p), dtype=[("x", "<f4"), ("y", "<f4"), ("z", "<f4"), ("r", "u1"), ("g", "u1"), ("b", "u1")])
    out["x"], out["y"], out["z"] = p.T
    out["r"], out["g"], out["b"] = rgb.T
    path.write_bytes(header.encode("ascii") + out.tobytes())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src", type=pathlib.Path, help="Polycam raw export: the .zip or its unzipped folder")
    ap.add_argument("out", type=pathlib.Path)
    ap.add_argument("--every", type=int, default=2, help="use every Nth depth pixel for the start points")
    args = ap.parse_args()

    with tempfile.TemporaryDirectory() as tmp:
        kf = find_keyframes(args.src.expanduser(), tmp)
        (args.out / "images").mkdir(parents=True, exist_ok=True)
        frames, pts, cols = [], [], []
        for cam_path in sorted((kf / "cameras").glob("*.json")):
            stem = cam_path.stem
            img_path = kf / "images" / f"{stem}.jpg"
            if not img_path.exists():
                print(f"skipping {stem}: no photo")
                continue
            cam = json.loads(cam_path.read_text())
            c2w = camera_to_world(cam)
            shutil.copy(img_path, args.out / "images" / img_path.name)
            frames.append({
                "file_path": f"images/{img_path.name}",
                "transform_matrix": c2w.tolist(),
                "fl_x": cam["fx"], "fl_y": cam["fy"], "cx": cam["cx"], "cy": cam["cy"],
                "w": cam["width"], "h": cam["height"],
            })
            depth = kf / "depth" / f"{stem}.png"
            if depth.exists():
                with Image.open(img_path) as im:
                    p, c = lift(depth, kf / "confidence" / f"{stem}.png", im.convert("RGB"), cam, c2w, args.every)
                pts.append(p)
                cols.append(c)
        if not frames:
            raise SystemExit("no usable keyframes")
        meta = {"camera_model": "OPENCV", "frames": frames}
        if pts:
            write_points(args.out / "points.ply", np.concatenate(pts), np.concatenate(cols))
            meta["ply_file_path"] = "points.ply"
        (args.out / "transforms.json").write_text(json.dumps(meta, indent=1))
    n = sum(len(p) for p in pts)
    print(f"{len(frames)} photos, {n:,} start points -> {args.out}")


if __name__ == "__main__":
    main()
