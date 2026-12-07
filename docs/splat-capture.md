# Photo-trained splat capture plan

The goal is a photoreal Walk view. The prototype is built: the Walk view draws a Gaussian splat
in place of the scan mesh, and the hidden mesh still casts the live sun's shadows and takes
clicks. The splat in use now (`scan/scan.splat`, from `scripts/scan/splat.py`) was generated
from the mesh, so it looks like the mesh. This plan replaces it with one trained from photos.

## 1. When to capture

- **Season (your call).** A splat records exactly what the garden looked like that day. A
  capture now (December) shows bare, dormant beds all year round. Options:
  - Capture once now, to prove the pipeline.
  - Capture again in early summer, when the beds are full. This is the one to keep.
- **Light.** Use a bright overcast day with no sun and no hard shadows. Any light in the photos
  is baked into the splat, and the live sun's shadows are drawn on top of it. Baked hard shadows
  would clash with the live ones, and they would show at every time of day.
- **Wind.** Still air. Moving leaves and grass blur into soft, smeary splats.
- **Time.** Late morning to early afternoon, so the light stays even through the whole capture
  (about 20–30 minutes).

## 2. App: Scaniverse

**Scaniverse** is the first choice. It is free, it trains the splat on the phone (no upload,
no account needed), and it exports a standard 3DGS `.ply` that the viewer loads directly.
Polycam is the fallback: it made the existing mesh, but its splat export may need a paid plan
(its raw-data export works too; see section 6).

Settings, before you start:
- New scan → **Splat** mode (not Mesh). If it offers an area size, pick **Large / Area**, not
  Object.
- Phone: charged above 80% and at least 5 GB free. Turn on Do Not Disturb, so a call or
  notification doesn't interrupt the recording.
- Clean the camera lens. A smudge turns into haze across the whole splat.

## 3. How to walk it

The capture is a video-like stream of frames. Splat quality comes from many sharp frames that
see every surface from several angles, so: **slow, steady, and overlapping**.

1. Clear people, hoses, tools and the car out of the way. Anything that moves during the capture
   turns into a ghost. Stay out of your own shot (watch your shadow too).
2. Hold the phone in landscape with both hands, elbows in. Walk at half your normal pace, about
   one step per second. If the app shows a "slow down" warning, stop until it clears.
3. **Loop 1, chest height.** Walk the outside edge of the garden, pointing inward at the
   beds.
4. **Loop 2, waist to knee height,** tilted slightly down, to cover the bed sides and the
   ground.
5. **Paths.** Walk each path between beds, both ways, panning slowly side to side.
6. **Problem areas.** Make extra slow passes around the shed corner, the greenhouse and the
   stone wall: these are where the current scan glitches.
7. Don't point the phone at open sky or turn fast. Keep each frame overlapping the last by about
   two thirds.

**One session or several?** Scaniverse's on-phone splat has a size limit, and a long recording
can fail to process. If the whole garden in one go takes more than about 10 minutes, split it:
- Do it as **sections** (for example, front beds, back beds, shed and greenhouse), each its own
  scan, each overlapping its neighbours by a bed or so.
- Each section's PLY can be aligned into the garden with `--part --into` (section 5), one after
  another.

Glass will still look rough: the greenhouse panes reflect, and splats handle reflections poorly.
Expect it to look worse than the rest of the garden.

## 4. Process and hand-off

1. In Scaniverse, let it **process on the device** at the highest quality it offers (Detail /
   Ultra). Keep the app open and the phone plugged in; this can take several minutes.
2. Look at the result in the app before you leave the garden. If an area is blurry or has
   holes, rescan that section now, while the light is the same.
3. **Share / Export → PLY** (Gaussian splat). Not SPZ, not OBJ, not a video.
4. AirDrop it to the Mac and drop it at `scan/incoming.ply` (the `scan/*.ply` pattern keeps it
   out of git). Name sections `scan/incoming-front.ply` and so on. Expect 50–500 MB each.
5. Run the alignment below, or tell me.

## 5. After the capture

The alignment script and the loader are built and tested. They were checked against a
scrambled copy of the test splat (`scan/scan.splat`), not against a real capture yet.

1. **Align: `scripts/scan/align_splat.py`.** The app's splat is in its own frame. The script
   finds the turn, scale and offset that put it on the mesh, then:
   - crops anything more than 1 m outside the mesh or above 12 m (sky floaters, neighbours'
     trees);
   - writes `scan/scan.ply` in scan coordinates, with the transform baked into the positions,
     rotations and scales.

   ```bash
   uv run --with numpy --with scipy --with pillow --with pygltflib \
       python scripts/scan/align_splat.py scan/incoming.ply
   ```

   Options: `--out` (default `scan/scan.ply`), `--margin` (crop margin in metres, default 1),
   `--max-height` (default 12), and `--fixed-scale`, which keeps the app's scale. Use that for
   a LiDAR phone's export, which is already in metres.

   **A section, not the whole garden:** add `--part`, and `--into` the splat to lay it into.
   It finds the section's place on the mesh (by height-map matching, then point fitting), drops
   the base splat's splats under it, and writes the two together:

   ```bash
   uv run --with numpy --with scipy --with pillow --with pygltflib \
       python scripts/scan/align_splat.py scan/incoming-front.ply --part --into scan/scan.splat
   # next section goes into the result of the last
   uv run --with numpy --with scipy --with pillow --with pygltflib \
       python scripts/scan/align_splat.py scan/incoming-back.ply --part --into scan/scan.ply
   ```

   `--part` needs metres with y up, which a LiDAR phone's export already is. It searches every
   5° of heading and says how much worse the best placement elsewhere fits. Under 1.25× it
   warns that the placement is a guess: a flat, plain patch (lawn, a mulched strip under
   leaves) looks the same in many places. Sections that take in a bed edge, a path and a corner
   place reliably; the 11/22 Polycam bed did not (1.15×), so it is not in the Walk view.

   It takes one to two minutes. Check two things:
   - The printed **fit error** should be a few centimetres. It warns over 10 cm.
   - The **overlay**, `scan/scan.overlay.png`, is a top-down view of the splat over the mesh.
     The beds and paths should coincide.

   Colour detail (spherical harmonics, the part that makes colour shift with view angle) is
   dropped to degree 0, which makes baking the rotation straightforward. That detail matters
   little outdoors under overcast light.

   The self-test scrambles a mesh-made splat and checks the script undoes it (about 2 min):

   ```bash
   uv run --with numpy --with scipy --with pillow --with pygltflib --with pytest \
       pytest scripts/scan/test_align_splat.py -q
   ```
2. **Loader.** The Walk page tries `scan.ksplat`, then `scan.ply`, then `scan.splat`, and uses
   the first that exists. So once `scan/scan.ply` is written it replaces the mesh-made
   `scan.splat` with no other change. Delete `scan.ply` to go back.
   - If the PLY is slow to load, convert it to `.ksplat` (the library's compressed format).
     That is not built yet.
3. **Tuning** (not done; needs the real capture).
   - Retune the day, dusk and night tint and the shadow strength (`SPLAT_*` in `scene.ts`)
     against the real colours.
   - Check the frame rate on the Mac and an iPhone. If it is slow, lower the splat count or the
     alpha cut-off.

## 6. From Polycam raw data instead

Polycam's raw export (Settings → Developer mode on, then Export → Raw data) is a zip of the
keyframe photos with their solved camera poses and LiDAR depth. That is enough to train a splat
on the Mac with [Brush](https://github.com/ArthurBrussee/brush), no Scaniverse needed:

```bash
uv run --with numpy --with pillow python scripts/scan/polycam_to_nerfstudio.py \
    ~/Downloads/capture.zip scan/train
brush_app scan/train --total-steps 15000 --sh-degree 0 \
    --export-every 15000 --export-path scan/train/out --export-name 'splat.ply'
```

Then align it as a section (`--part --into`). Polycam keeps only about 40–200 keyframes, far
fewer than Scaniverse uses, so expect a softer result: fine for one bed, thin for a garden.

## 7. Done when

- In Overview, Shed corner and Walk, the splat sits on the mesh with no visible offset. Bed tags
  sit on the beds.
- The live shadows fall where the splat shows the objects casting them.
- It runs smoothly on the iPhone in Walk.
- `?splat=off` still gives the mesh view.
