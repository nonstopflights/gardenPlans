"""Render the original Polycam scan straight down, orthographic and textured, in the bed frame.

The output is a drop-in, sharper replacement for docs/ortho_uv.png: the same extent
(u -22..14 m, v -20..-4 m; GardenPlanView's PlanScan.extent and plan.template.html's
<image x=-22 y=4 width=36 height=16>), the same orientation (u to the right, v up, so the
top-left pixel is u=-22, v=-4) and a transparent background where the scan has no surface.

Coordinates: scan x = u, scan -z = v, scan y = height (README, data/site.json). The GLB has
no node transforms, so vertex positions are used as they are.

Each pixel shows the top-most surface (a z-buffer on interpolated height), textured with a
bilinear sample of the original 4096 px JPEG textures.

    uv run --with numpy --with pillow --with pygltflib \\
        python scripts/scan/ortho.py [--glb scan/original/11_5_2026.glb] [--ppm 200] \\
        [--out docs/ortho_hi.webp] [--compare docs/ortho_uv.png]

--ppm is pixels per metre (200 = 5.1 px per inch -> 7200 x 3200). --compare downsamples the
result to the old image's size and prints the colour difference and the best-fit pixel shift,
as an alignment check.
"""
import argparse
import io
import pathlib

import numpy as np
import pygltflib
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
# PlanScan.extent in app/Sources/GardenMac/GardenPlanView.swift, metres in the bed frame.
MIN_U, MAX_U, MIN_V, MAX_V = -22.0, 14.0, -20.0, -4.0

COMPONENTS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}
DTYPES = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}


def accessor(gltf, blob, index):
    a = gltf.accessors[index]
    view = gltf.bufferViews[a.bufferView]
    n = COMPONENTS[a.type]
    dtype = np.dtype(DTYPES[a.componentType])
    start = (view.byteOffset or 0) + (a.byteOffset or 0)
    stride = view.byteStride or dtype.itemsize * n
    raw = np.frombuffer(blob, np.uint8, count=stride * (a.count - 1) + dtype.itemsize * n, offset=start)
    if stride == dtype.itemsize * n:
        return raw.view(dtype).reshape(a.count, n) if n > 1 else raw.view(dtype)
    rows = np.lib.stride_tricks.as_strided(raw, (a.count, dtype.itemsize * n), (stride, 1))
    return rows.copy().view(dtype).reshape(a.count, n)


def load(glb):
    """Yields (positions, uvs, triangles, texture RGB array) per primitive."""
    gltf = pygltflib.GLTF2().load(str(glb))
    blob = gltf.binary_blob()
    for mesh in gltf.meshes:
        for prim in mesh.primitives:
            pos = accessor(gltf, blob, prim.attributes.POSITION).astype(np.float64)
            uv = accessor(gltf, blob, prim.attributes.TEXCOORD_0).astype(np.float64)
            tri = accessor(gltf, blob, prim.indices).astype(np.int64).reshape(-1, 3)
            tex_index = gltf.materials[prim.material].pbrMetallicRoughness.baseColorTexture.index
            image = gltf.images[gltf.textures[tex_index].source]
            view = gltf.bufferViews[image.bufferView]
            data = blob[view.byteOffset or 0:(view.byteOffset or 0) + view.byteLength]
            tex = np.asarray(Image.open(io.BytesIO(data)).convert("RGB"))
            yield pos, uv, tri, tex


def render(glb, ppm):
    width, height = round((MAX_U - MIN_U) * ppm), round((MAX_V - MIN_V) * ppm)
    zbuf = np.full((height, width), -np.inf, np.float32)
    owner = np.full((height, width), -1, np.int16)
    ubuf = np.zeros((height, width), np.float32)
    vbuf = np.zeros((height, width), np.float32)
    textures = []
    eps = -1e-4  # include shared edges so neighbouring triangles leave no cracks

    for m, (pos, uv, tri, tex) in enumerate(load(glb)):
        textures.append(tex)
        # Pixel coordinates; pixel (i, j) has its centre at (j + 0.5, i + 0.5).
        px = (pos[:, 0] - MIN_U) * ppm
        py = (MAX_V - (-pos[:, 2])) * ppm
        h = pos[:, 1]
        X, Y, Z = px[tri], py[tri], h[tri]
        x0 = np.floor(X.min(1) - 0.5).astype(int) + 1
        x1 = np.floor(X.max(1) - 0.5).astype(int)
        y0 = np.floor(Y.min(1) - 0.5).astype(int) + 1
        y1 = np.floor(Y.max(1) - 0.5).astype(int)
        keep = (x1 >= 0) & (y1 >= 0) & (x0 < width) & (y0 < height) & (x1 >= x0) & (y1 >= y0)
        area = (X[:, 1] - X[:, 0]) * (Y[:, 2] - Y[:, 0]) - (X[:, 2] - X[:, 0]) * (Y[:, 1] - Y[:, 0])
        keep &= np.abs(area) > 1e-9  # vertical faces have no footprint from above
        for t in np.nonzero(keep)[0]:
            ax, ay, bx, by, cx, cy = X[t, 0], Y[t, 0], X[t, 1], Y[t, 1], X[t, 2], Y[t, 2]
            i0, i1 = max(y0[t], 0), min(y1[t], height - 1)
            j0, j1 = max(x0[t], 0), min(x1[t], width - 1)
            gx, gy = np.meshgrid(np.arange(j0, j1 + 1) + 0.5, np.arange(i0, i1 + 1) + 0.5)
            d = area[t]
            w0 = ((bx - gx) * (cy - gy) - (cx - gx) * (by - gy)) / d
            w1 = ((cx - gx) * (ay - gy) - (ax - gx) * (cy - gy)) / d
            w2 = 1.0 - w0 - w1
            inside = (w0 >= eps) & (w1 >= eps) & (w2 >= eps)
            if not inside.any():
                continue
            z = w0 * Z[t, 0] + w1 * Z[t, 1] + w2 * Z[t, 2]
            zb = zbuf[i0:i1 + 1, j0:j1 + 1]
            win = inside & (z > zb)
            if not win.any():
                continue
            a, b, c = tri[t]
            zb[win] = z[win]
            owner[i0:i1 + 1, j0:j1 + 1][win] = m
            ubuf[i0:i1 + 1, j0:j1 + 1][win] = (w0 * uv[a, 0] + w1 * uv[b, 0] + w2 * uv[c, 0])[win]
            vbuf[i0:i1 + 1, j0:j1 + 1][win] = (w0 * uv[a, 1] + w1 * uv[b, 1] + w2 * uv[c, 1])[win]

    out = np.zeros((height, width, 4), np.uint8)
    for m, tex in enumerate(textures):
        sel = owner == m
        if not sel.any():
            continue
        th, tw = tex.shape[:2]
        # glTF texture coordinates: (0, 0) is the top-left of the image. Bilinear, wrapped.
        fx = np.mod(ubuf[sel], 1.0) * tw - 0.5
        fy = np.mod(vbuf[sel], 1.0) * th - 0.5
        ix, iy = np.floor(fx).astype(int), np.floor(fy).astype(int)
        ax_, ay_ = (fx - ix)[:, None], (fy - iy)[:, None]
        xa, xb = np.mod(ix, tw), np.mod(ix + 1, tw)
        ya, yb = np.mod(iy, th), np.mod(iy + 1, th)
        t = tex.astype(np.float32)
        rgb = ((t[ya, xa] * (1 - ax_) + t[ya, xb] * ax_) * (1 - ay_)
               + (t[yb, xa] * (1 - ax_) + t[yb, xb] * ax_) * ay_)
        out[sel, :3] = np.clip(rgb + 0.5, 0, 255).astype(np.uint8)
        out[sel, 3] = 255
    return Image.fromarray(out, "RGBA")


def compare(image, reference):
    ref = np.asarray(Image.open(reference).convert("RGBA")).astype(np.float32)
    small = np.asarray(image.resize((ref.shape[1], ref.shape[0]), Image.LANCZOS)).astype(np.float32)
    both = (ref[..., 3] > 0) & (small[..., 3] > 0)
    diff = np.abs(ref[..., :3] - small[..., :3])[both].mean()
    cover = ((ref[..., 3] > 0) == (small[..., 3] > 0)).mean()
    # Best integer shift by phase correlation on luminance.
    a = ref[..., :3].mean(-1) * both
    b = small[..., :3].mean(-1) * both
    f = np.fft.fft2(a - a.mean()) * np.conj(np.fft.fft2(b - b.mean()))
    r = np.fft.ifft2(f / (np.abs(f) + 1e-9)).real
    dy, dx = np.unravel_index(np.argmax(r), r.shape)
    dy = dy - r.shape[0] if dy > r.shape[0] // 2 else dy
    dx = dx - r.shape[1] if dx > r.shape[1] // 2 else dx
    print(f"vs {reference}: mean |RGB diff| {diff:.1f}/255 where both have surface, "
          f"coverage agreement {cover:.1%}, best shift ({dx}, {dy}) px at {ref.shape[1]} px wide")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--glb", default=ROOT / "scan/original/11_5_2026.glb", type=pathlib.Path)
    p.add_argument("--out", default=ROOT / "docs/ortho_hi.webp", type=pathlib.Path)
    p.add_argument("--ppm", default=200.0, type=float, help="pixels per metre (39.37 per px/in)")
    p.add_argument("--quality", default=86, type=int, help="WebP/JPEG quality")
    p.add_argument("--compare", type=pathlib.Path, help="reference image to check alignment against")
    args = p.parse_args()

    image = render(args.glb, args.ppm)
    suffix = args.out.suffix.lower()
    if suffix == ".webp":
        image.save(args.out, "WEBP", quality=args.quality, method=6)
    elif suffix in (".jpg", ".jpeg"):
        image.convert("RGB").save(args.out, "JPEG", quality=args.quality, optimize=True)
    else:
        image.save(args.out, optimize=True)
    print(f"{args.out}: {image.width} x {image.height} px, {args.ppm / 39.37:.2f} px/in, "
          f"{args.out.stat().st_size / 1e6:.1f} MB")
    if args.compare:
        compare(image, args.compare)


if __name__ == "__main__":
    main()
