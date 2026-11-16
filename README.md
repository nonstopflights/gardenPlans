# Elchert Garden Plans

A raised-bed garden in Willow Street, PA, turned into data: a LiDAR scan, a measured plan, a sun and shadow model, a planting guide, and a 3D walkthrough.

## What's here

| Path | What it is |
| --- | --- |
| `site/plan.template.html` | Measured top-down plan (13 beds, dimensions, scan underlay). `__ORTHO__` is replaced with a base64 WebP of the scan. |
| `site/sunmap.template.html` | Interactive sun map: daily sun hours per bed, time-of-day shadows, adjustable tree heights. `__SUNJS__` and `__DSM__` are inlined at build time. |
| `site/walk.template.html` | three.js walkthrough of the scan with live sun and shadows. Loads `scene.json` and the textures in `scan/`. |
| `site/sun.js` | The sun engine shared by every page and script: NOAA solar position (checked against pvlib to 0.01°), US Eastern DST, and ray-marched shadows through the height model. |
| `data/dsm.json` | Height model around the garden at 0.5 m: oaks, back-fence trees, white pines, giant arborvitae, house, shed, greenhouse, borders. Heights are estimates you can change. |
| `data/beds.json` | Bed centers and sizes in the bed-aligned frame (u → SE along the rows, v → NE). |
| `data/*.json` | Computed results: sun hours by bed, time-of-day splits, crop-shading matrix, walkthrough terrain. |
| `scan/` | The Polycam scan, cleaned and compressed: `scene.json` (glTF with embedded geometry) and seven 2048 px WebP textures. `scan/original/` (gitignored) holds the full-quality export `11_5_2026.glb` (same geometry, 4096 px JPEGs). From it, `scripts/scan/ortho.py` renders the plan underlay `docs/ortho_hi.webp` (7200 × 3200, same extent as `docs/ortho_uv.png`) and `scripts/scan/to_usdz.py` writes `scan/original/garden_scan.usdz` for RealityKit. Both are re-runnable with `uv run --with …` (see each script). |
| `scripts/` | The processing pipeline (Python + Node). |
| `docs/` | Plant list from the Garden Planner, and reference renders. |

## Coordinates

- The scan's own axes are the bed-aligned frame: scan `x` = u (bearing 133°, SE), scan `-z` = v (bearing 43°, NE).
- True north: rotate the scan −43.0° about Y. That was matched to the arborvitae row on aerial imagery, agreeing within 1°.
- Location: 39.932° N, 76.280° W. Frost dates are Apr 28 and Oct 11.

## Rebuilding

```bash
# Python 3.11+ with numpy, scipy, trimesh, opencv-python-headless, matplotlib, pillow
# Node 20+ with playwright (for renders) and three@0.169.0
node scripts/sun/check_solar.js        # sun positions vs known values
python3 scripts/sun/dsm.py             # rebuild the height model -> dsm.json
node scripts/sun/compute.js            # sun hours per bed
node scripts/sun/cropshade.js          # how much a 6 ft crop in each bed shades its neighbours
```

The scripts were written in a scratch workspace, so some input and output paths (for example `../ground.npy`, `../frame.npy`, `dsm.json`) point at that layout. Adjust them to `data/` when you rerun them.

## Data contract and Mac app

`data/` is the shared source for every client. `data/manifest.json` lists each file with its schema (`data/schema/`), size and SHA-256 under a `contractVersion`. Clients accept the same major version. The Mac app reads it through the `GardenKit` Swift package. A future iOS app can reuse GardenKit, and a web app can fetch `data/manifest.json` directly.

```bash
scripts/app/sync_data.sh               # validate data/, rebuild the manifest, copy into the package
cd app && swift test                   # GardenKit contract tests
cd app && swift run GardenMac          # the Mac app (needs Xcode selected: sudo xcode-select -s /Applications/Xcode.app)
```

Run `sync_data.sh` after any change under `data/`. The copy in `app/Sources/GardenKit/Resources/data` is generated and not committed. The build plan is in [docs/garden-app-plan.md](docs/garden-app-plan.md).

## Key findings

- Light comes mostly in the morning from the SE and runs down the rows. After about 2 pm the oaks and the back-fence trees cut most of it.
- Tall crops go in A1, A2, B1 and B2 only, short crops in A3, A4 and R, and tall plants sit on the NW side of each bed.
- Summer gives every bed 6.5–10 h of direct sun. In September the SE end drops to 1.5–3.5 h.

## Open questions

- Is there still a large tree just NE of the shed? It's marked unconfirmed in the model.
- How tall are the trees behind the back fence? The model uses 30 ft.
- What grew in each bed in 2026? That's needed for crop rotation.
