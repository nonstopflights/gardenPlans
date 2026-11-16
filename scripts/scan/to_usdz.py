"""Convert the original Polycam GLB to a USDZ that RealityKit can load (Entity(contentsOf:)).

    uv run --with usd-core --with numpy --with pygltflib --with pillow \\
        python scripts/scan/to_usdz.py [--glb scan/original/11_5_2026.glb] \\
        [--out scan/original/garden_scan.usdz] [--max-texture 4096] [--limit-mb 40]

Geometry is copied as is (7 meshes, metres, y up, glTF's counter-clockwise winding, which is
USD's default right-handed orientation). Each mesh gets a UsdPreviewSurface with its base-colour
texture (rough, non-metallic). Texture coordinates are flipped (st = u, 1 - v) because glTF's
origin is the top-left of the image and USD's is the bottom-left.

The original 4096 px JPEGs are stored byte for byte. If the package would be over --limit-mb,
the textures are re-encoded at 2048 px instead (or pass --max-texture 2048).

Placement in the Mac app's 3D scene (WalkScene / WalkFrame: x east, y up, z south): the scan's
own axes are the bed frame (scan x = u, scan -z = v, scan y = the same heights as terrain.json),
with the same origin. So the scan entity needs only a rotation of -43 degrees about +y, the same
angle as WalkFrame.bedYaw:

    entity.orientation = simd_quatf(angle: -43 * .pi / 180, axis: [0, 1, 0])
    entity.position = .zero
"""
import argparse
import io
import pathlib
import sys
import tempfile

import numpy as np
import pygltflib
from PIL import Image
from pxr import Gf, Sdf, Usd, UsdGeom, UsdShade, UsdUtils

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from ortho import ROOT, accessor  # noqa: E402


def read_glb(glb):
    gltf = pygltflib.GLTF2().load(str(glb))
    blob = gltf.binary_blob()
    meshes = []
    for mesh in gltf.meshes:
        for prim in mesh.primitives:
            pos = accessor(gltf, blob, prim.attributes.POSITION).astype(np.float32)
            uv = accessor(gltf, blob, prim.attributes.TEXCOORD_0).astype(np.float32)
            tri = accessor(gltf, blob, prim.indices).astype(np.int32).reshape(-1)
            tex = gltf.textures[gltf.materials[prim.material].pbrMetallicRoughness.baseColorTexture.index]
            image = gltf.images[tex.source]
            view = gltf.bufferViews[image.bufferView]
            data = blob[view.byteOffset or 0:(view.byteOffset or 0) + view.byteLength]
            meshes.append((pos, uv, tri, bytes(data)))
    return meshes


def write_textures(meshes, folder, max_px):
    names = []
    for i, (_, _, _, data) in enumerate(meshes):
        name = f"textures/scan_{i + 1}.jpg"
        path = folder / name
        path.parent.mkdir(exist_ok=True)
        image = Image.open(io.BytesIO(data))
        if max(image.size) <= max_px and image.format == "JPEG":
            path.write_bytes(data)
        else:
            image = image.convert("RGB")
            image.thumbnail((max_px, max_px), Image.LANCZOS)
            image.save(path, "JPEG", quality=88, optimize=True)
        names.append(name)
    return names


def build(meshes, folder, max_px, out):
    textures = write_textures(meshes, folder, max_px)
    layer = folder / "garden_scan.usdc"
    stage = Usd.Stage.CreateNew(str(layer))
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.y)
    UsdGeom.SetStageMetersPerUnit(stage, 1.0)
    root = UsdGeom.Xform.Define(stage, "/GardenScan")
    stage.SetDefaultPrim(root.GetPrim())
    UsdGeom.Scope.Define(stage, "/GardenScan/Materials")

    lo, hi = np.full(3, np.inf), np.full(3, -np.inf)
    for i, ((pos, uv, tri, _), texture) in enumerate(zip(meshes, textures)):
        material = UsdShade.Material.Define(stage, f"/GardenScan/Materials/Scan_{i + 1}")
        surface = UsdShade.Shader.Define(stage, f"{material.GetPath()}/Surface")
        surface.CreateIdAttr("UsdPreviewSurface")
        surface.CreateInput("roughness", Sdf.ValueTypeNames.Float).Set(1.0)
        surface.CreateInput("metallic", Sdf.ValueTypeNames.Float).Set(0.0)
        reader = UsdShade.Shader.Define(stage, f"{material.GetPath()}/STReader")
        reader.CreateIdAttr("UsdPrimvarReader_float2")
        reader.CreateInput("varname", Sdf.ValueTypeNames.String).Set("st")
        sampler = UsdShade.Shader.Define(stage, f"{material.GetPath()}/BaseColor")
        sampler.CreateIdAttr("UsdUVTexture")
        sampler.CreateInput("file", Sdf.ValueTypeNames.Asset).Set(texture)
        sampler.CreateInput("sourceColorSpace", Sdf.ValueTypeNames.Token).Set("sRGB")
        sampler.CreateInput("wrapS", Sdf.ValueTypeNames.Token).Set("repeat")
        sampler.CreateInput("wrapT", Sdf.ValueTypeNames.Token).Set("repeat")
        sampler.CreateInput("st", Sdf.ValueTypeNames.Float2).ConnectToSource(reader.ConnectableAPI(), "result")
        sampler.CreateOutput("rgb", Sdf.ValueTypeNames.Float3)
        surface.CreateInput("diffuseColor", Sdf.ValueTypeNames.Color3f).ConnectToSource(sampler.ConnectableAPI(), "rgb")
        material.CreateSurfaceOutput().ConnectToSource(surface.ConnectableAPI(), "surface")

        mesh = UsdGeom.Mesh.Define(stage, f"/GardenScan/Scan_{i + 1}")
        mesh.CreateSubdivisionSchemeAttr(UsdGeom.Tokens.none)
        mesh.CreatePointsAttr(pos.tolist())
        mesh.CreateFaceVertexCountsAttr([3] * (len(tri) // 3))
        mesh.CreateFaceVertexIndicesAttr(tri.tolist())
        mesh.CreateExtentAttr([Gf.Vec3f(*map(float, pos.min(0))), Gf.Vec3f(*map(float, pos.max(0)))])
        st = UsdGeom.PrimvarsAPI(mesh).CreatePrimvar("st", Sdf.ValueTypeNames.TexCoord2fArray,
                                                     UsdGeom.Tokens.vertex)
        st.Set(np.c_[uv[:, 0], 1.0 - uv[:, 1]].tolist())
        UsdShade.MaterialBindingAPI.Apply(mesh.GetPrim()).Bind(material)
        lo, hi = np.minimum(lo, pos.min(0)), np.maximum(hi, pos.max(0))

    stage.GetRootLayer().Save()
    if out.exists():
        out.unlink()
    if not UsdUtils.CreateNewARKitUsdzPackage(str(layer), str(out)):
        sys.exit("usdz packaging failed")
    return lo, hi


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--glb", default=ROOT / "scan/original/11_5_2026.glb", type=pathlib.Path)
    p.add_argument("--out", default=ROOT / "scan/original/garden_scan.usdz", type=pathlib.Path)
    p.add_argument("--max-texture", default=4096, type=int)
    p.add_argument("--limit-mb", default=40.0, type=float)
    args = p.parse_args()

    meshes = read_glb(args.glb)
    max_px = args.max_texture
    while True:
        with tempfile.TemporaryDirectory() as tmp:
            lo, hi = build(meshes, pathlib.Path(tmp), max_px, args.out)
        size = args.out.stat().st_size / 1e6
        if size <= args.limit_mb or max_px <= 2048:
            break
        print(f"{size:.1f} MB with {max_px} px textures is over {args.limit_mb} MB; retrying at 2048 px")
        max_px = 2048
    verts = sum(len(m[0]) for m in meshes)
    tris = sum(len(m[2]) // 3 for m in meshes)
    print(f"{args.out}: {size:.1f} MB, {len(meshes)} meshes, {verts} verts, {tris} triangles, "
          f"{max_px} px textures")
    print(f"bounds (scan axes, m): min {np.round(lo, 3).tolist()} max {np.round(hi, 3).tolist()}")


if __name__ == "__main__":
    main()
