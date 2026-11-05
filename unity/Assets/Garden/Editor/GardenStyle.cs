using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using Object = UnityEngine.Object;
using Random = System.Random;

namespace Garden.EditorTools
{
    /// <summary>
    /// Builds every visible object in the walk scene. The ground, beds, shed, greenhouse, fence, borders, hedge,
    /// pavers, compost bins, house and the surrounding trees all come from garden_world.json and the measured layout.
    /// Colours come only from <see cref="Palette"/>. Meshes are combined per material and saved under Generated/Meshes.
    /// </summary>
    public static class GardenStyle
    {
        const string Gen = GardenSceneBuilder.GenDir;
        static readonly Vector2 YardCentre = new Vector2(4f, 13f);

        static Shader lit;
        static StringBuilder log;
        static Random rng;
        static Field field;
        static Texture2D paint;
        static readonly Dictionary<string, Mesh> shapes = new Dictionary<string, Mesh>();

        static Material grass, mulch, soil, tank, bark, leafDark, leafMid, leafLight, pine, conifer, holly,
                        cedar, weathered, linen, poppy, shedPaint, roof, window, terracotta, glass;

        /// <summary>Height of the stylized ground at a scene x, z.</summary>
        public static float Ground(float x, float z) => field.At(x, z);

        public static GameObject Build(GardenWorldData data, Shader litShader, StringBuilder report, out Collider groundCollider)
        {
            lit = litShader; log = report; rng = new Random(20260621); shapes.Clear();
            paint = PaintNoise();
            Materials();
            field = new Field(data);

            var root = new GameObject("Garden (stylized)");
            groundCollider = BuildGround(root.transform);
            BuildBeds(data, root.transform);
            BuildStructures(root.transform);
            BuildBorders(root.transform);
            BuildTrees(root.transform);
            BuildShedTree(data, root.transform);
            return root;
        }

        // ------------------------------------------------------------------ materials

        static void Materials()
        {
            grass = Mat("Grass", Palette.Meadow);
            mulch = Mat("Mulch", Palette.Mulch);
            soil = Mat("Soil", Palette.Soil);
            tank = Mat("GalvanizedTank", Palette.Zinc, 0.42f, 0.3f);
            bark = Mat("Bark", Palette.Bark);
            leafDark = Mat("FoliageDark", Palette.FoliageDark, 0.15f);
            leafMid = Mat("FoliageMid", Palette.FoliageMid, 0.15f);
            leafLight = Mat("FoliageLight", Palette.FoliageLight, 0.15f);
            pine = Mat("Pine", Palette.Pine, 0.12f);
            conifer = Mat("Conifer", Palette.Fir, 0.12f);
            holly = Mat("Holly", Palette.FoliageDark, 0.42f);
            cedar = Mat("Cedar", Palette.Cedar);
            weathered = Mat("WeatheredWood", Palette.Weathered);
            linen = Mat("Linen", Palette.Linen, 0.2f);
            poppy = Mat("Poppy", Palette.Poppy, 0.35f);
            shedPaint = Mat("ShedPaint", Palette.ShedPaint, 0.18f);
            roof = Mat("Roof", Palette.Roof, 0.2f);
            window = Mat("Window", Palette.Window, 0.75f);
            terracotta = Mat("Terracotta", Palette.Terracotta);
            glass = Mat("Glass", Palette.Glass, 0.9f, 0f, true);
        }

        static Material Mat(string name, Color c, float smooth = 0.1f, float metal = 0f, bool transparent = false)
        {
            var m = new Material(lit) { name = name };
            if (transparent)
            {
                m.SetColor("_BaseColor", c);
                m.SetFloat("_Surface", 1f); m.SetFloat("_Blend", 0f);
                m.SetFloat("_SrcBlend", (float)BlendMode.SrcAlpha); m.SetFloat("_DstBlend", (float)BlendMode.OneMinusSrcAlpha);
                m.SetFloat("_SrcBlendAlpha", (float)BlendMode.One); m.SetFloat("_DstBlendAlpha", (float)BlendMode.OneMinusSrcAlpha);
                m.SetFloat("_ZWrite", 0f); m.SetFloat("_Cull", (float)CullMode.Off);
                m.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
                m.renderQueue = (int)RenderQueue.Transparent;
                m.SetShaderPassEnabled("ShadowCaster", false);
            }
            else
            {
                // The paint texture averages about 0.92, so lift the tint to keep the palette colour on average.
                const float lift = 1f / 0.92f;
                m.SetColor("_BaseColor", new Color(c.r * lift, c.g * lift, c.b * lift, 1f));
                m.SetTexture("_BaseMap", paint);
            }
            m.SetFloat("_Smoothness", smooth);
            m.SetFloat("_Metallic", metal);
            AssetDatabase.CreateAsset(m, $"{Gen}/Materials/{name}.mat");
            return m;
        }

        /// <summary>Soft, tiling value noise around 0.92: just enough to make flat colour look painted.</summary>
        static Texture2D PaintNoise()
        {
            const int N = 256;
            var r = new Random(7);
            int[] cells = { 4, 8, 16, 32 };
            float[] weights = { 0.35f, 0.3f, 0.2f, 0.15f };
            var lattice = cells.Select(c => { var a = new float[c * c]; for (int i = 0; i < a.Length; i++) a[i] = (float)r.NextDouble(); return a; }).ToArray();
            var px = new Color32[N * N];
            for (int y = 0; y < N; y++)
                for (int x = 0; x < N; x++)
                {
                    float v = 0f;
                    for (int o = 0; o < cells.Length; o++)
                    {
                        int c = cells[o];
                        float fx = x * c / (float)N, fy = y * c / (float)N;
                        int ix = (int)fx, iy = (int)fy;
                        float tx = Smooth(fx - ix), ty = Smooth(fy - iy);
                        int x1 = (ix + 1) % c, y1 = (iy + 1) % c;
                        var L = lattice[o];
                        float a = Mathf.Lerp(L[iy * c + ix], L[iy * c + x1], tx);
                        float b = Mathf.Lerp(L[y1 * c + ix], L[y1 * c + x1], tx);
                        v += weights[o] * Mathf.Lerp(a, b, ty);
                    }
                    byte g = (byte)Mathf.RoundToInt(255f * (0.84f + 0.16f * v));
                    px[y * N + x] = new Color32(g, g, g, 255);
                }
            var tex = new Texture2D(N, N, TextureFormat.RGBA32, true) { name = "PaintNoise", wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Trilinear, anisoLevel = 4 };
            tex.SetPixels32(px); tex.Apply(true);
            AssetDatabase.CreateAsset(tex, Gen + "/PaintNoise.asset");
            return tex;
        }

        static float Smooth(float t) => t * t * (3f - 2f * t);

        // ------------------------------------------------------------------ ground

        static Collider BuildGround(Transform parent)
        {
            int W = field.W, H = field.H;
            var verts = new Vector3[W * H];
            var uv = new Vector2[W * H];
            for (int i = 0; i < verts.Length; i++)
            {
                verts[i] = new Vector3(field.xz[i].x, field.y[i], field.xz[i].y);
                uv[i] = field.xz[i] / 8f;
            }
            var tris = new List<int>((W - 1) * (H - 1) * 6);
            for (int r = 0; r < H - 1; r++)
                for (int c = 0; c < W - 1; c++)
                {
                    int i = r * W + c;
                    AddTri(tris, verts, i, i + 1, i + W, Vector3.up);
                    AddTri(tris, verts, i + 1, i + W + 1, i + W, Vector3.up);
                }
            var mesh = new Mesh { name = "Ground", indexFormat = IndexFormat.UInt32 };
            mesh.vertices = verts; mesh.uv = uv; mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals(); mesh.RecalculateBounds();
            SaveMesh(mesh, "Ground");

            var go = new GameObject("Ground");
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>(); mr.sharedMaterial = grass;
            var col = go.AddComponent<MeshCollider>(); col.sharedMesh = mesh;

            // A wide field past the scanned area, so the horizon is grass instead of the skybox's ground colour.
            var edge = new List<float>();
            for (int c = 0; c < W; c++) { edge.Add(field.y[c]); edge.Add(field.y[(H - 1) * W + c]); }
            for (int r = 0; r < H; r++) { edge.Add(field.y[r * W]); edge.Add(field.y[r * W + W - 1]); }
            edge.Sort();
            // Keep it under every ground height: the yard sits lower than the scan's edges, and a field above it hides the beds.
            float farY = Mathf.Min(edge[edge.Count / 2], field.y.Min()) - 0.25f;
            var far = new MB();
            float s = 700f;
            far.Quad(far.Add(new Vector3(-s, farY, -s)), far.Add(new Vector3(s, farY, -s)), far.Add(new Vector3(s, farY, s)), far.Add(new Vector3(-s, farY, s)), Vector3.up);
            var farMesh = far.ToMesh("FarField");
            farMesh.uv = farMesh.vertices.Select(v => new Vector2(v.x, v.z) / 8f).ToArray();
            SaveMesh(farMesh, "FarField");
            var farGo = new GameObject("Far Field");
            farGo.transform.SetParent(parent, false);
            farGo.AddComponent<MeshFilter>().sharedMesh = farMesh;
            var fr = farGo.AddComponent<MeshRenderer>(); fr.sharedMaterial = grass; fr.shadowCastingMode = ShadowCastingMode.Off;

            log.AppendLine($"ground: {W}x{H} grid, {field.FilledCount} of {W * H} heights filled under trees, buildings and beds; far field at y {farY:0.00}");
            return col;
        }

        static void AddTri(List<int> t, Vector3[] v, int a, int b, int c, Vector3 hint)
        {
            if (Vector3.Dot(Vector3.Cross(v[b] - v[a], v[c] - v[a]), hint) < 0f) (b, c) = (c, b);
            t.Add(a); t.Add(b); t.Add(c);
        }

        // ------------------------------------------------------------------ beds

        static readonly HashSet<string> TomatoBeds = new HashSet<string> { "A1", "A2", "B1", "B2" };
        const float TankHeight = 0.6f, SoilDepth = 0.09f;

        static void BuildBeds(GardenWorldData data, Transform parent)
        {
            var root = new GameObject("Beds");
            root.transform.SetParent(parent, false);
            var tanks = new Kit("Beds");
            var plants = new Kit("Bed Plants");
            int plantCount = 0;
            foreach (var b in data.beds) plantCount += BuildBed(b, root.transform, tanks, plants);
            tanks.Flush(root.transform);
            plants.Flush(root.transform);
            log.AppendLine($"beds: {data.beds.Length} galvanized tanks, {plantCount} plants");
        }

        static int BuildBed(GardenWorldData.Bed b, Transform parent, Kit tanks, Kit plants)
        {
            float cx = b.pos[0], cz = b.pos[2];
            bool alongZ = b.l >= b.w;
            float len = Mathf.Max(b.w, b.l), wid = Mathf.Min(b.w, b.l);
            float r = b.round ? b.w / 2f : wid / 2f;
            float half = b.round ? 0f : len / 2f - r;
            // Local (across, along) to scene xz.
            Vector2 L(float across, float along) => alongZ ? new Vector2(cx + across, cz + along) : new Vector2(cx + along, cz + across);

            float g = Mathf.Min(Ground(cx, cz), Mathf.Min(Ground(L(0, half + r).x, L(0, half + r).y), Ground(L(0, -half - r).x, L(0, -half - r).y)));

            // Outline with outward normals, in local coordinates.
            var pts = new List<Vector2>(); var nrm = new List<Vector2>();
            if (b.round)
                for (int k = 0; k < 40; k++) { float a = 2f * Mathf.PI * k / 40; var n = new Vector2(Mathf.Cos(a), Mathf.Sin(a)); pts.Add(n * r); nrm.Add(n); }
            else
                foreach (var (from, end) in new[] { (0f, half), (Mathf.PI, -half) })
                    for (int k = 0; k <= 16; k++)
                    {
                        float a = from + Mathf.PI * k / 16; var n = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
                        pts.Add(new Vector2(n.x * r, end + n.y * r)); nrm.Add(n);
                    }

            // Corrugated wall: (outward offset, height) from below grade, up the outside, over the rolled rim and down to the soil.
            var profile = new List<Vector2> { new Vector2(0f, -0.3f), new Vector2(0f, 0.12f) };
            foreach (float h in new[] { 0.15f, 0.30f, 0.45f })
            { profile.Add(new Vector2(0.018f, h - 0.02f)); profile.Add(new Vector2(0.018f, h + 0.02f)); profile.Add(new Vector2(0f, h + 0.05f)); }
            profile.Add(new Vector2(0f, 0.56f)); profile.Add(new Vector2(0.035f, 0.59f)); profile.Add(new Vector2(0.02f, 0.625f));
            profile.Add(new Vector2(-0.02f, 0.62f)); profile.Add(new Vector2(-0.03f, 0.59f)); profile.Add(new Vector2(-0.03f, TankHeight - SoilDepth));

            var wall = new MB();
            int n0 = pts.Count;
            var ring = new int[profile.Count, n0];
            for (int k = 0; k < profile.Count; k++)
                for (int i = 0; i < n0; i++)
                {
                    var p = pts[i] + nrm[i] * profile[k].x; var w = L(p.x, p.y);
                    ring[k, i] = wall.Add(new Vector3(w.x, g + profile[k].y, w.y));
                }
            for (int k = 0; k + 1 < profile.Count; k++)
            {
                var d = profile[k + 1] - profile[k];
                for (int i = 0; i < n0; i++)
                {
                    int j = (i + 1) % n0;
                    var nw = L(nrm[i].x, nrm[i].y) - L(0, 0);
                    var hint = new Vector3(nw.x, 0f, nw.y) * d.y + Vector3.up * -d.x;
                    wall.Quad(ring[k, i], ring[k, j], ring[k + 1, j], ring[k + 1, i], hint);
                }
            }
            tanks.Add(wall.ToMesh("Tank " + b.id), Matrix4x4.identity, tank);

            float soilY = g + TankHeight - SoilDepth;
            var top = new MB();
            var w0 = L(0, 0);
            int centre = top.Add(new Vector3(w0.x, soilY + 0.03f, w0.y));
            var rim = new int[n0];
            for (int i = 0; i < n0; i++) { var p = pts[i] + nrm[i] * -0.03f; var w = L(p.x, p.y); rim[i] = top.Add(new Vector3(w.x, soilY, w.y)); }
            for (int i = 0; i < n0; i++) top.Tri(centre, rim[i], rim[(i + 1) % n0], Vector3.up);
            tanks.Add(top.ToMesh("Soil " + b.id), Matrix4x4.identity, soil);

            // The marker keeps the measured footprint and blocks walking through the tank.
            var marker = new GameObject("Bed " + b.id);
            marker.transform.SetParent(parent, false);
            marker.transform.position = new Vector3(cx, g + TankHeight / 2f, cz);
            var bm = marker.AddComponent<BedMarker>(); bm.bedId = b.id; bm.width = b.w; bm.length = b.l; bm.round = b.round;
            var box = marker.AddComponent<BoxCollider>(); box.size = new Vector3(b.w, TankHeight, b.l);

            // Planting, seeded per bed so rebuilds match.
            var pr = new Random(b.id.GetHashCode() ^ 0x5eed);
            int count = 0;
            if (b.round)
            {
                for (int k = 0; k < 5; k++)
                {
                    float a = k * 2f * Mathf.PI / 5f + 0.3f, rr = k == 0 ? 0f : r * 0.48f;
                    var w = k == 0 ? w0 : L(Mathf.Cos(a) * rr, Mathf.Sin(a) * rr);
                    Herb(plants, new Vector3(w.x, soilY, w.y), pr); count++;
                }
                return count;
            }
            bool tomatoes = TomatoBeds.Contains(b.id);
            float stepAlong = tomatoes ? 0.6f : 0.5f, stepAcross = tomatoes ? 0.55f : 0.45f;
            int nAlong = Mathf.Max(1, Mathf.FloorToInt((len - 0.45f) / stepAlong) + 1);
            int nAcross = Mathf.Max(1, Mathf.FloorToInt((wid - 0.45f) / stepAcross) + 1);
            for (int ia = 0; ia < nAlong; ia++)
                for (int ic = 0; ic < nAcross; ic++)
                {
                    float along = (ia - (nAlong - 1) / 2f) * stepAlong, across = (ic - (nAcross - 1) / 2f) * stepAcross;
                    if (Mathf.Sqrt(across * across + Mathf.Pow(Mathf.Max(Mathf.Abs(along) - half, 0f), 2f)) > r - 0.18f) continue;
                    var w = L(across + Jit(pr, 0.04f), along + Jit(pr, 0.04f));
                    var at = new Vector3(w.x, soilY, w.y);
                    if (tomatoes) Tomato(plants, at, pr); else Leafy(plants, at, pr);
                    count++;
                }
            return count;
        }

        static void Leafy(Kit k, Vector3 at, Random r)
        {
            var m = r.NextDouble() < 0.55 ? leafLight : leafMid;
            float s = Range(r, 0.17f, 0.23f);
            Sphere(k, at + new Vector3(0f, 0.06f, 0f), new Vector3(s, s * Range(r, 0.6f, 0.8f), s), m, 2, r);
            if (r.NextDouble() < 0.5)
                Sphere(k, at + new Vector3(Jit(r, 0.08f), 0.1f, Jit(r, 0.08f)), Vector3.one * s * 0.6f, m == leafLight ? leafMid : leafLight, 1, r);
        }

        static void Tomato(Kit k, Vector3 at, Random r)
        {
            Box(k, at + new Vector3(0.12f, 0.7f, 0f), Quaternion.identity, new Vector3(0.03f, 1.5f, 0.03f), cedar);
            float[] ys = { 0.32f, 0.7f, 1.05f };
            for (int i = 0; i < ys.Length; i++)
            {
                float s = Range(r, 0.2f, 0.26f) * (i == 2 ? 0.8f : 1f);
                Sphere(k, at + new Vector3(Jit(r, 0.06f), ys[i], Jit(r, 0.06f)), new Vector3(s, s * 0.9f, s), i == 1 ? leafDark : leafMid, 2, r);
            }
            int fruit = r.Next(4, 7);
            for (int i = 0; i < fruit; i++)
            {
                float a = Range(r, 0f, Mathf.PI * 2f), y = Range(r, 0.25f, 0.95f);
                var p = at + new Vector3(Mathf.Cos(a) * 0.22f, y, Mathf.Sin(a) * 0.22f);
                Sphere(k, p, Vector3.one * Range(r, 0.04f, 0.055f), poppy, 1, r);
            }
        }

        static void Herb(Kit k, Vector3 at, Random r)
        {
            float s = Range(r, 0.16f, 0.22f);
            Sphere(k, at + new Vector3(0f, 0.08f, 0f), new Vector3(s, s * 1.1f, s), leafLight, 2, r);
            for (int i = 0; i < 3; i++)
                Sphere(k, at + new Vector3(Jit(r, 0.12f), 0.2f + Range(r, 0f, 0.1f), Jit(r, 0.12f)), Vector3.one * 0.035f, linen, 1, r);
        }

        // ------------------------------------------------------------------ structures

        static void BuildStructures(Transform parent)
        {
            var root = new GameObject("Structures");
            root.transform.SetParent(parent, false);
            var kit = new Kit("Structures");

            // Pavers: greenhouse door to the round bed.
            foreach (float z in new[] { 12.1f, 12.8f, 13.5f })
            {
                float x = 9.8f + Jit(rng, 0.04f);
                Box(kit, new Vector3(x, Ground(x, z) + 0.015f, z), Quaternion.Euler(0f, Jit(rng, 6f), 0f), new Vector3(0.6f, 0.06f, 0.6f), terracotta);
            }

            Greenhouse(kit, root.transform);
            Shed(kit, root.transform);
            Fence(kit, root.transform);
            Compost(kit, root.transform);
            House(kit, root.transform);
            kit.Flush(root.transform);
        }

        static void Greenhouse(Kit kit, Transform parent)
        {
            float x0 = 8.7f, x1 = 11.1f, z0 = 13.85f, z1 = 17.1f, xm = (x0 + x1) / 2f;
            float g = MinGround(x0, x1, z0, z1), eave = g + 1.75f, ridge = g + 2.3f;
            const float t = 0.055f;

            // Cedar sill, white frame.
            foreach (var (a, b) in Rect(x0, x1, z0, z1, g + 0.06f)) Beam(kit, a, b, 0.1f, cedar);
            var zs = Enumerable.Range(0, 5).Select(i => Mathf.Lerp(z0, z1, i / 4f)).ToArray();
            foreach (float z in zs)
            {
                Beam(kit, new Vector3(x0, g, z), new Vector3(x0, eave, z), t, linen);
                Beam(kit, new Vector3(x1, g, z), new Vector3(x1, eave, z), t, linen);
                Beam(kit, new Vector3(x0, eave, z), new Vector3(xm, ridge, z), t, linen);
                Beam(kit, new Vector3(x1, eave, z), new Vector3(xm, ridge, z), t, linen);
            }
            Beam(kit, new Vector3(x0, eave, z0), new Vector3(x0, eave, z1), t, linen);
            Beam(kit, new Vector3(x1, eave, z0), new Vector3(x1, eave, z1), t, linen);
            Beam(kit, new Vector3(xm, ridge, z0), new Vector3(xm, ridge, z1), t, linen);
            foreach (float z in new[] { z0, z1 }) Beam(kit, new Vector3(x0, g + 0.9f, z), new Vector3(x1, g + 0.9f, z), t, linen);
            for (int i = 0; i + 1 < zs.Length; i++)
            {
                Beam(kit, new Vector3(x0, g + 0.9f, zs[i]), new Vector3(x0, g + 0.9f, zs[i + 1]), t, linen);
                Beam(kit, new Vector3(x1, g + 0.9f, zs[i]), new Vector3(x1, g + 0.9f, zs[i + 1]), t, linen);
            }
            // Door frame on the paver side.
            foreach (float dx in new[] { -0.4f, 0.4f }) Beam(kit, new Vector3(xm + dx, g, z0), new Vector3(xm + dx, g + 1.75f, z0), t, linen);

            var gl = new MB();
            void Q(Vector3 a, Vector3 b, Vector3 c, Vector3 d) => gl.Quad(gl.Add(a), gl.Add(b), gl.Add(c), gl.Add(d), Vector3.Cross(b - a, d - a));
            float y0 = g + 0.1f;
            Q(new Vector3(x0, y0, z0), new Vector3(x0, y0, z1), new Vector3(x0, eave, z1), new Vector3(x0, eave, z0));
            Q(new Vector3(x1, y0, z0), new Vector3(x1, y0, z1), new Vector3(x1, eave, z1), new Vector3(x1, eave, z0));
            Q(new Vector3(x0, y0, z0), new Vector3(x1, y0, z0), new Vector3(x1, eave, z0), new Vector3(x0, eave, z0));
            Q(new Vector3(x0, y0, z1), new Vector3(x1, y0, z1), new Vector3(x1, eave, z1), new Vector3(x0, eave, z1));
            Q(new Vector3(x0, eave, z0), new Vector3(xm, ridge, z0), new Vector3(xm, ridge, z1), new Vector3(x0, eave, z1));
            Q(new Vector3(x1, eave, z0), new Vector3(xm, ridge, z0), new Vector3(xm, ridge, z1), new Vector3(x1, eave, z1));
            foreach (float z in new[] { z0, z1 })
                gl.Tri(gl.Add(new Vector3(x0, eave, z)), gl.Add(new Vector3(x1, eave, z)), gl.Add(new Vector3(xm, ridge, z)), Vector3.forward);
            kit.Add(gl.ToMesh("Greenhouse glass"), Matrix4x4.identity, glass);

            Blocker(parent, "Greenhouse", new Vector3(xm, g + 1.15f, (z0 + z1) / 2f), Quaternion.identity, new Vector3(x1 - x0, 2.3f, z1 - z0));
        }

        static void Shed(Kit kit, Transform parent)
        {
            float x0 = 14.25f, x1 = 18.6f, z0 = 13.4f, z1 = 16.6f;
            float xm = (x0 + x1) / 2f, zm = (z0 + z1) / 2f, w = x1 - x0, d = z1 - z0;
            float g = MinGround(x0, x1, z0, z1), eave = g + 2.15f, ridge = g + 2.9f;

            Box(kit, new Vector3(xm, (g - 0.3f + eave) / 2f, zm), Quaternion.identity, new Vector3(w, eave - g + 0.3f, d), shedPaint);
            kit.Add(Prism(), Matrix4x4.TRS(new Vector3(xm, eave, zm), Quaternion.identity, new Vector3(w, ridge - eave, d)), shedPaint);

            // Roof slabs with overhang, ridge cap, fascia.
            const float over = 0.25f;
            var ridgeL = new Vector3(x0 - over, ridge + 0.06f, zm); var ridgeR = new Vector3(x1 + over, ridge + 0.06f, zm);
            float slope = (ridge - eave) / (d / 2f);
            foreach (float side in new[] { -1f, 1f })
            {
                float ez = zm + side * (d / 2f + over);
                var e = new Vector3(xm, eave - over * slope + 0.06f, ez);
                var top = new Vector3(xm, ridge + 0.06f, zm);
                Slab(kit, e, top, Vector3.right, w + 2f * over, 0.08f, roof);
                Beam(kit, new Vector3(x0 - over, e.y - 0.06f, ez), new Vector3(x1 + over, e.y - 0.06f, ez), 0.09f, linen);
            }
            Beam(kit, ridgeL, ridgeR, 0.12f, linen);
            foreach (float x in new[] { x0, x1 })
                foreach (float z in new[] { z0, z1 })
                    Beam(kit, new Vector3(x, g - 0.1f, z), new Vector3(x, eave, z), 0.12f, linen);
            // Gable bargeboards.
            foreach (float x in new[] { x0 - 0.03f, x1 + 0.03f })
            {
                Beam(kit, new Vector3(x, eave, z0 - 0.05f), new Vector3(x, ridge + 0.02f, zm), 0.1f, linen);
                Beam(kit, new Vector3(x, eave, z1 + 0.05f), new Vector3(x, ridge + 0.02f, zm), 0.1f, linen);
            }
            // Board-and-batten on the long walls.
            for (float x = x0 + 0.4f; x < x1 - 0.2f; x += 0.42f)
                foreach (float z in new[] { z0 - 0.02f, z1 + 0.02f })
                    Box(kit, new Vector3(x, (g + eave) / 2f, z), Quaternion.identity, new Vector3(0.05f, eave - g, 0.04f), shedPaint);

            // Poppy door on the garden side (-X), with a white frame and Z brace.
            float dz = 15.0f, dw = 0.95f, dh = 1.95f, fx = x0 - 0.03f;
            Box(kit, new Vector3(fx, g + dh / 2f, dz), Quaternion.identity, new Vector3(0.06f, dh, dw), poppy);
            Beam(kit, new Vector3(fx - 0.02f, g, dz - dw / 2f - 0.05f), new Vector3(fx - 0.02f, g + dh + 0.08f, dz - dw / 2f - 0.05f), 0.09f, linen);
            Beam(kit, new Vector3(fx - 0.02f, g, dz + dw / 2f + 0.05f), new Vector3(fx - 0.02f, g + dh + 0.08f, dz + dw / 2f + 0.05f), 0.09f, linen);
            Beam(kit, new Vector3(fx - 0.02f, g + dh + 0.05f, dz - dw / 2f - 0.09f), new Vector3(fx - 0.02f, g + dh + 0.05f, dz + dw / 2f + 0.09f), 0.1f, linen);
            Beam(kit, new Vector3(fx - 0.05f, g + 0.35f, dz - dw / 2f + 0.06f), new Vector3(fx - 0.05f, g + 0.35f, dz + dw / 2f - 0.06f), 0.07f, linen);
            Beam(kit, new Vector3(fx - 0.05f, g + dh - 0.35f, dz - dw / 2f + 0.06f), new Vector3(fx - 0.05f, g + dh - 0.35f, dz + dw / 2f - 0.06f), 0.07f, linen);
            Beam(kit, new Vector3(fx - 0.05f, g + 0.4f, dz + dw / 2f - 0.08f), new Vector3(fx - 0.05f, g + dh - 0.4f, dz - dw / 2f + 0.08f), 0.06f, linen);
            Sphere(kit, new Vector3(fx - 0.08f, g + 1.0f, dz + dw / 2f - 0.15f), Vector3.one * 0.035f, linen, 1, rng);

            // Window on the -Z wall.
            float wx = xm + 0.6f, wy = g + 1.35f, ww = 0.8f, wh = 0.65f, wz = z0 - 0.03f;
            Box(kit, new Vector3(wx, wy, wz), Quaternion.identity, new Vector3(ww, wh, 0.04f), window);
            foreach (var (a, b) in new[] {
                (new Vector3(wx - ww / 2f, wy - wh / 2f, wz - 0.03f), new Vector3(wx + ww / 2f, wy - wh / 2f, wz - 0.03f)),
                (new Vector3(wx - ww / 2f, wy + wh / 2f, wz - 0.03f), new Vector3(wx + ww / 2f, wy + wh / 2f, wz - 0.03f)),
                (new Vector3(wx - ww / 2f, wy - wh / 2f, wz - 0.03f), new Vector3(wx - ww / 2f, wy + wh / 2f, wz - 0.03f)),
                (new Vector3(wx + ww / 2f, wy - wh / 2f, wz - 0.03f), new Vector3(wx + ww / 2f, wy + wh / 2f, wz - 0.03f)),
                (new Vector3(wx, wy - wh / 2f, wz - 0.03f), new Vector3(wx, wy + wh / 2f, wz - 0.03f)),
                (new Vector3(wx - ww / 2f, wy, wz - 0.03f), new Vector3(wx + ww / 2f, wy, wz - 0.03f)) })
                Beam(kit, a, b, 0.07f, linen);
            Box(kit, new Vector3(wx, wy - wh / 2f - 0.06f, wz - 0.04f), Quaternion.identity, new Vector3(ww + 0.2f, 0.06f, 0.1f), linen);

            Blocker(parent, "Shed", new Vector3(xm, g + 1.4f, zm), Quaternion.identity, new Vector3(w, 2.8f, d));
        }

        static void Fence(Kit kit, Transform parent)
        {
            const float zf = 18.1f, xa = -10.5f, xb = 19f, height = 1.8f;
            int posts = Mathf.CeilToInt((xb - xa) / 2.4f);
            for (int i = 0; i <= posts; i++)
            {
                float x = Mathf.Lerp(xa, xb, i / (float)posts), g = Ground(x, zf);
                Beam(kit, new Vector3(x, g - 0.2f, zf - 0.05f), new Vector3(x, g + height + 0.05f, zf - 0.05f), 0.1f, cedar);
                if (i == posts) break;
                float xn = Mathf.Lerp(xa, xb, (i + 1) / (float)posts), gn = Ground(xn, zf);
                foreach (float h in new[] { 0.35f, 1.45f })
                    Beam(kit, new Vector3(x, g + h, zf - 0.05f), new Vector3(xn, gn + h, zf - 0.05f), 0.07f, cedar);
            }
            int boards = 0;
            for (float x = xa + 0.08f; x < xb; x += 0.155f, boards++)
            {
                float g = Ground(x, zf), h = height + ((boards % 2 == 0) ? 0f : -0.03f);
                Box(kit, new Vector3(x, g - 0.05f + h / 2f, zf + 0.01f), Quaternion.identity, new Vector3(0.14f, h + 0.1f, 0.022f), weathered);
            }
            float gm = Ground((xa + xb) / 2f, zf);
            Blocker(parent, "Back fence", new Vector3((xa + xb) / 2f, gm + 1f, zf), Quaternion.identity, new Vector3(xb - xa, 4f, 0.3f));
        }

        static void Compost(Kit kit, Transform parent)
        {
            float x0 = -9.6f, x1 = -8.35f, z0 = 8.65f, z1 = 11.1f, zm = (z0 + z1) / 2f;
            float g = MinGround(x0, x1, z0, z1);
            foreach (var (za, zb) in new[] { (z0, zm - 0.03f), (zm + 0.03f, z1) })
            {
                foreach (float x in new[] { x0, x1 }) foreach (float z in new[] { za, zb })
                    Beam(kit, new Vector3(x, g - 0.1f, z), new Vector3(x, g + 1.05f, z), 0.09f, cedar);
                for (int s = 0; s < 5; s++)
                    foreach (var (a, b) in Rect(x0, x1, za, zb, g + 0.12f + s * 0.19f))
                        Slab(kit, a, b, Vector3.up, 0.12f, 0.03f, cedar);
                Box(kit, new Vector3((x0 + x1) / 2f, g + 0.3f, (za + zb) / 2f), Quaternion.identity, new Vector3(x1 - x0 - 0.08f, 0.62f, zb - za - 0.08f), soil);
            }
            Blocker(parent, "Compost bins", new Vector3((x0 + x1) / 2f, g + 0.5f, zm), Quaternion.identity, new Vector3(x1 - x0, 1f, z1 - z0));
        }

        /// <summary>Outline of the house from its east/north corners, converted into scene coordinates.</summary>
        static Vector2[] HouseCorners()
        {
            Vector2 ToScene(float e, float n)
            {
                float u = e * Mathf.Sin(133f * Mathf.Deg2Rad) + n * Mathf.Cos(133f * Mathf.Deg2Rad);
                float v = e * Mathf.Sin(43f * Mathf.Deg2Rad) + n * Mathf.Cos(43f * Mathf.Deg2Rad);
                var p = GardenFrame.FromUV(u, v, 0f); return new Vector2(p.x, p.z);
            }
            return new[] { ToScene(-8.5f, 10.1f), ToScene(11.5f, 4.3f), ToScene(14.3f, 13.9f), ToScene(-5.7f, 19.7f) };
        }

        static void House(Kit kit, Transform parent)
        {
            var c = HouseCorners();
            var centre2 = (c[0] + c[1] + c[2] + c[3]) / 4f;
            var ax = (c[1] - c[0]); float L = ax.magnitude; ax /= L;
            var az = (c[3] - c[0]); float W = az.magnitude; az /= W;
            float g = c.Min(p => Ground(p.x, p.y)) - 0.05f;
            const float eaveH = 3.1f, ridgeH = 5.5f;
            var rot = Quaternion.LookRotation(new Vector3(az.x, 0f, az.y), Vector3.up); // local x runs along the long side
            Vector3 P(float lx, float y, float lz) => new Vector3(centre2.x, 0f, centre2.y) + rot * new Vector3(lx, 0f, lz) + Vector3.up * y;

            Box(kit, P(0, g + 0.15f, 0), rot, new Vector3(L + 0.15f, 0.7f, W + 0.15f), roof);
            Box(kit, P(0, g + (eaveH + 0.4f) / 2f, 0), rot, new Vector3(L, eaveH + 0.4f, W), linen);
            kit.Add(Prism(), Matrix4x4.TRS(P(0, g + eaveH + 0.4f, 0), rot, new Vector3(L, ridgeH - eaveH, W)), linen);
            const float over = 0.45f;
            float slope = (ridgeH - eaveH) / (W / 2f);
            var axis3 = rot * Vector3.right;
            foreach (float side in new[] { -1f, 1f })
            {
                var e = P(0, g + 0.4f + eaveH - over * slope + 0.08f, side * (W / 2f + over));
                var top = P(0, g + 0.4f + ridgeH + 0.08f, 0);
                Slab(kit, e, top, axis3, L + 2f * over, 0.14f, roof);
                Beam(kit, e - axis3 * (L / 2f + over) - Vector3.up * 0.08f, e + axis3 * (L / 2f + over) - Vector3.up * 0.08f, 0.14f, linen);
            }

            // Windows and a door on the side that faces the garden (local -z).
            float face = -W / 2f - 0.03f;
            for (int i = 0; i < 6; i++)
            {
                float lx = -L / 2f + L * (i + 0.5f) / 6f;
                if (i == 3)
                {
                    Box(kit, P(lx, g + 0.4f + 1.05f, face), rot, new Vector3(1.0f, 2.1f, 0.06f), cedar);
                    continue;
                }
                foreach (float wy in new[] { g + 0.4f + 1.55f })
                {
                    Box(kit, P(lx, wy, face), rot, new Vector3(1.1f, 1.3f, 0.05f), window);
                    Box(kit, P(lx, wy, face - 0.02f), rot, new Vector3(0.07f, 1.3f, 0.05f), linen);
                    Box(kit, P(lx, wy, face - 0.02f), rot, new Vector3(1.1f, 0.07f, 0.05f), linen);
                    Box(kit, P(lx, wy - 0.7f, face - 0.04f), rot, new Vector3(1.3f, 0.08f, 0.12f), weathered);
                    Box(kit, P(lx, wy + 0.7f, face - 0.04f), rot, new Vector3(1.3f, 0.1f, 0.1f), weathered);
                }
            }
            Blocker(parent, "House", P(0, g + 2.5f, 0), rot, new Vector3(L, 5f, W));
        }

        // ------------------------------------------------------------------ borders, hedge, shrubs

        static void BuildBorders(Transform parent)
        {
            var root = new GameObject("Borders");
            root.transform.SetParent(parent, false);
            var kit = new Kit("Borders");

            // Back border: mulch strip, arborvitae against the fence, hydrangeas in front.
            Overlay(kit, Chaikin(new List<Vector2> { new Vector2(-7.6f, 16.3f), new Vector2(8.4f, 16.3f), new Vector2(8.4f, 17.95f), new Vector2(-7.6f, 17.95f) }, 2), mulch);
            for (int k = 0; k <= 8; k++)
            {
                float x = 7.4f - 1.725f * k, z = 17.3f;
                Arborvitae(kit, new Vector3(x, Ground(x, z), z), 2.7f + Jit(rng, 0.15f), 0.6f, conifer);
            }
            for (int k = 0; k < 8; k++)
            {
                float x = 7.4f - 1.725f * (k + 0.5f), z = 16.85f;
                Hydrangea(kit, new Vector3(x, Ground(x, z), z));
            }

            // Holly hedge along the house side of the lawn.
            int hollies = 0;
            for (int k = 2; k <= 12; k++, hollies++)
            {
                float x = 8.1f - 1.3f * k, z = 8.65f - 0.0409f * x;
                var at = new Vector3(x, Ground(x, z), z);
                Sphere(kit, at + Vector3.up * 0.55f, new Vector3(0.6f, 0.58f, 0.55f), holly, 2, rng);
                Sphere(kit, at + new Vector3(0.35f, 0.4f, Jit(rng, 0.1f)), Vector3.one * 0.38f, holly, 2, rng);
                Sphere(kit, at + new Vector3(-0.35f, 0.42f, Jit(rng, 0.1f)), Vector3.one * 0.36f, holly, 2, rng);
            }

            // The two curved mulch beds, traced from the plan.
            Vector2 Px(float px, float py) => new Vector2(5f + (px - 450f) / 50f, 13f - (py - 450f) / 50f);
            var bed1 = new[] { (480, 690), (530, 685), (590, 690), (640, 700), (655, 730), (640, 770), (590, 790), (530, 780), (495, 760), (478, 725) };
            var bed2 = new[] { (700, 690), (760, 670), (830, 680), (880, 710), (890, 760), (860, 800), (800, 800), (740, 780), (705, 740) };
            Overlay(kit, Chaikin(bed1.Select(p => Px(p.Item1, p.Item2)).ToList(), 3), mulch);
            Overlay(kit, Chaikin(bed2.Select(p => Px(p.Item1, p.Item2)).ToList(), 3), mulch);
            var shrubs = new[] { new Vector2(5.9f, 7.76f), new Vector2(6.36f, 7.2f), new Vector2(6.9f, 6.84f), new Vector2(8.24f, 7.0f), new Vector2(8.44f, 7.74f),
                                 new Vector2(10.8f, 7.8f), new Vector2(11.4f, 7.0f), new Vector2(12.0f, 6.4f), new Vector2(12.7f, 6.4f) };
            for (int i = 0; i < shrubs.Length; i++)
            {
                var s = shrubs[i]; var at = new Vector3(s.x, Ground(s.x, s.y), s.y);
                float rr = Range(rng, 0.36f, 0.48f);
                Sphere(kit, at + Vector3.up * rr * 0.75f, new Vector3(rr, rr * 0.85f, rr), i % 2 == 0 ? leafMid : leafLight, 2, rng);
                Sphere(kit, at + new Vector3(Jit(rng, 0.2f), rr * 0.5f, Jit(rng, 0.2f)), Vector3.one * rr * 0.65f, i % 2 == 0 ? leafLight : leafMid, 2, rng);
                if (i % 3 == 1)
                    for (int f = 0; f < 5; f++)
                        Sphere(kit, at + new Vector3(Jit(rng, rr * 0.7f), rr * 1.35f + Jit(rng, 0.05f), Jit(rng, rr * 0.7f)), Vector3.one * 0.06f, linen, 1, rng);
            }
            kit.Flush(root.transform);
            log.AppendLine($"borders: 9 arborvitae, 8 hydrangeas, {hollies} holly, {shrubs.Length} border shrubs, 3 mulch beds");
        }

        static void Hydrangea(Kit kit, Vector3 at)
        {
            for (int i = 0; i < 3; i++)
            {
                float a = i * 2.1f + Jit(rng, 0.3f);
                Sphere(kit, at + new Vector3(Mathf.Cos(a) * 0.15f, 0.38f, Mathf.Sin(a) * 0.15f), new Vector3(0.36f, 0.32f, 0.36f), leafMid, 2, rng);
            }
            for (int i = 0; i < 7; i++)
            {
                float a = Range(rng, 0f, Mathf.PI * 2f), rr = Range(rng, 0.1f, 0.33f);
                Sphere(kit, at + new Vector3(Mathf.Cos(a) * rr, Range(rng, 0.62f, 0.78f), Mathf.Sin(a) * rr), Vector3.one * Range(rng, 0.1f, 0.13f), linen, 1, rng);
            }
        }

        static void Arborvitae(Kit kit, Vector3 at, float h, float r, Material m, int sub = 2)
        {
            Sphere(kit, at + Vector3.up * 0.4f * h, new Vector3(r, 0.42f * h, r), m, sub, rng);
            Sphere(kit, at + new Vector3(Jit(rng, 0.15f * r), 0.52f * h, Jit(rng, 0.15f * r)), new Vector3(0.85f * r, 0.3f * h, 0.85f * r), m, sub, rng);
            kit.Add(Cone(10), Matrix4x4.TRS(at + Vector3.up * 0.55f * h, Quaternion.Euler(0f, Range(rng, 0f, 360f), 0f), new Vector3(0.62f * r, 0.45f * h, 0.62f * r)), m);
        }

        // ------------------------------------------------------------------ trees from the terrain classes

        static void BuildTrees(Transform parent)
        {
            var root = new GameObject("Trees");
            root.transform.SetParent(parent, false);
            var near = new Kit("Trees Near");
            var far = new Kit("Trees Far");
            var colliders = new GameObject("Tree colliders");
            colliders.transform.SetParent(root.transform, false);

            float[] spacing = { 0f, 7f, 4.5f, 5f, 2.5f };
            var cands = new List<(Vector2 p, float h, int cls)>();
            int inYard = 0;
            for (int i = 0; i < field.y.Length; i++)
            {
                int cls = field.cls[i];
                if (cls < 1 || cls > 4) continue;
                float h = field.raw[i] - field.y[i];
                if (h < 2f) continue;
                if (InYard(field.xz[i])) { inYard++; continue; }
                cands.Add((field.xz[i], h, cls));
            }
            cands.Sort((a, b) => b.h.CompareTo(a.h));
            var placed = new List<(Vector2 p, int cls)>();
            var counts = new int[5];
            foreach (var c in cands)
            {
                bool ok = true;
                foreach (var q in placed)
                {
                    float min = (spacing[c.cls] + spacing[q.cls]) / 2f;
                    if ((q.p - c.p).sqrMagnitude < min * min) { ok = false; break; }
                }
                if (!ok) continue;
                placed.Add((c.p, c.cls)); counts[c.cls]++;
                float dist = Vector2.Distance(c.p, YardCentre);
                var kit = dist < 45f ? near : far;
                int sub = dist < 45f ? 2 : 1;
                var at = new Vector3(c.p.x, Ground(c.p.x, c.p.y), c.p.y);
                float trunkR;
                switch (c.cls)
                {
                    case 3: trunkR = Pine(kit, at, c.h, sub); break;
                    case 4: { float r = Mathf.Clamp(0.2f * c.h, 0.8f, 2.0f); Arborvitae(kit, at, c.h, r, conifer, sub); trunkR = r * 0.6f; break; }
                    default: trunkR = Deciduous(kit, at, c.h, c.cls, sub); break;
                }
                if (dist < 60f)
                {
                    var cgo = new GameObject("Trunk");
                    cgo.transform.SetParent(colliders.transform, false);
                    cgo.transform.position = at;
                    var cap = cgo.AddComponent<CapsuleCollider>();
                    cap.radius = trunkR; cap.height = 3f; cap.center = new Vector3(0f, 1.5f, 0f);
                }
            }
            near.Flush(root.transform);
            far.Flush(root.transform);
            log.AppendLine($"trees: {placed.Count} placed from {cands.Count} canopy points (oaks {counts[1]}, back-fence {counts[2]}, pines {counts[3]}, arborvitae {counts[4]}); {inYard} points skipped inside the modelled yard");
        }

        static bool InYard(Vector2 p)
        {
            if (p.x > -11f && p.x < 19.5f && p.y > 4f && p.y < 18.6f) return true;
            if (Vector2.Distance(p, new Vector2(16.28f, 10.4f)) < 6f) return true;
            return PointInPoly(p, HouseCorners());
        }

        static float Deciduous(Kit kit, Vector3 at, float h, int cls, int sub)
        {
            float R = Mathf.Clamp(h * 0.3f, 1.4f, cls == 1 ? 4.6f : 3.2f);
            float cy = Mathf.Max(h - R * 0.9f, R * 0.8f);
            float tr = Mathf.Clamp(0.025f * h, 0.12f, 0.45f);
            kit.Add(Cylinder(8), Matrix4x4.TRS(at + Vector3.down * 0.3f, Quaternion.identity, new Vector3(tr, cy + 0.3f, tr)), bark);
            var main = cls == 1 ? leafMid : leafLight;
            Sphere(kit, at + Vector3.up * cy, new Vector3(R, R * 0.88f, R), main, sub, rng);
            int n = 5 + rng.Next(0, 2);
            var pool = new[] { leafDark, leafMid, leafLight };
            for (int i = 0; i < n; i++)
            {
                float a = 2f * Mathf.PI * i / n + Jit(rng, 0.4f);
                float rr = R * Range(rng, 0.52f, 0.7f);
                var off = new Vector3(Mathf.Cos(a) * R * 0.6f, Jit(rng, 0.3f * R), Mathf.Sin(a) * R * 0.6f);
                Sphere(kit, at + Vector3.up * cy + off, new Vector3(rr, rr * 0.9f, rr), pool[rng.Next(pool.Length)], sub, rng);
            }
            return tr + 0.05f;
        }

        static float Pine(Kit kit, Vector3 at, float h, int sub)
        {
            float tr = Mathf.Clamp(0.022f * h, 0.12f, 0.4f);
            kit.Add(Cylinder(8), Matrix4x4.TRS(at + Vector3.down * 0.3f, Quaternion.identity, new Vector3(tr, 0.4f * h, tr)), bark);
            for (int i = 0; i < 4; i++)
            {
                float y = 0.22f * h + i * 0.17f * h, r = 0.25f * h * (1f - 0.2f * i);
                kit.Add(Cone(sub == 2 ? 12 : 8), Matrix4x4.TRS(at + Vector3.up * y, Quaternion.Euler(0f, Range(rng, 0f, 360f), 0f), new Vector3(r, 0.34f * h, r)), pine);
            }
            return tr + 0.05f;
        }

        static void BuildShedTree(GardenWorldData data, Transform parent)
        {
            var st = data.shedTree;
            var kit = new Kit("Shed Tree");
            var root = new GameObject("Tree by the shed");
            root.transform.SetParent(parent, false);
            var c = new Vector3(st.crown[0], st.crown[1], st.crown[2]);
            var rad = new Vector3(st.crownScale[0], st.crownScale[1], st.crownScale[2]);
            float g = Ground(c.x, c.z);
            kit.Add(Cylinder(10), Matrix4x4.TRS(new Vector3(c.x, g - 0.3f, c.z), Quaternion.identity, new Vector3(0.34f, c.y - g, 0.34f)), bark);
            // Two limbs into the crown.
            Beam(kit, new Vector3(c.x, c.y - rad.y * 0.6f, c.z), new Vector3(c.x + 1.4f, c.y - 0.5f, c.z + 0.8f), 0.22f, bark);
            Beam(kit, new Vector3(c.x, c.y - rad.y * 0.55f, c.z), new Vector3(c.x - 1.2f, c.y - 0.2f, c.z - 1.0f), 0.2f, bark);
            Sphere(kit, c, rad * 0.78f, leafMid, 2, rng);
            var pool = new[] { leafDark, leafMid, leafLight };
            for (int i = 0; i < 9; i++)
            {
                float a = 2f * Mathf.PI * i / 9f + Jit(rng, 0.3f), e = Range(rng, -0.35f, 0.55f);
                var dir = new Vector3(Mathf.Cos(a) * Mathf.Cos(e), Mathf.Sin(e), Mathf.Sin(a) * Mathf.Cos(e));
                float rr = Range(rng, 0.38f, 0.5f);
                Sphere(kit, c + Vector3.Scale(dir, rad * 0.58f), rad * rr, pool[i % 3], 2, rng);
            }
            kit.Flush(root.transform);
            var cgo = new GameObject("Trunk"); cgo.transform.SetParent(root.transform, false);
            cgo.transform.position = new Vector3(c.x, g, c.z);
            var cap = cgo.AddComponent<CapsuleCollider>(); cap.radius = 0.4f; cap.height = 3f; cap.center = new Vector3(0f, 1.5f, 0f);
        }

        // ------------------------------------------------------------------ placement helpers

        static float MinGround(float x0, float x1, float z0, float z1) =>
            Mathf.Min(Mathf.Min(Ground(x0, z0), Ground(x1, z0)), Mathf.Min(Ground(x0, z1), Ground(x1, z1)));

        static IEnumerable<(Vector3, Vector3)> Rect(float x0, float x1, float z0, float z1, float y)
        {
            yield return (new Vector3(x0, y, z0), new Vector3(x1, y, z0));
            yield return (new Vector3(x1, y, z0), new Vector3(x1, y, z1));
            yield return (new Vector3(x1, y, z1), new Vector3(x0, y, z1));
            yield return (new Vector3(x0, y, z1), new Vector3(x0, y, z0));
        }

        static void Blocker(Transform parent, string name, Vector3 centre, Quaternion rot, Vector3 size)
        {
            var go = new GameObject(name + " collider");
            go.transform.SetParent(parent, false);
            go.transform.SetPositionAndRotation(centre, rot);
            go.AddComponent<BoxCollider>().size = size;
        }

        static void Box(Kit k, Vector3 centre, Quaternion rot, Vector3 size, Material m) => k.Add(BoxMesh(), Matrix4x4.TRS(centre, rot, size), m);

        static void Sphere(Kit k, Vector3 centre, Vector3 radii, Material m, int sub, Random r) =>
            k.Add(Ico(sub), Matrix4x4.TRS(centre, Quaternion.Euler(0f, Range(r, 0f, 360f), 0f), radii), m);

        /// <summary>A box running from a to b, its width laid along <paramref name="side"/>.</summary>
        static void Slab(Kit k, Vector3 a, Vector3 b, Vector3 side, float width, float thick, Material m)
        {
            var f = b - a; float len = f.magnitude; f /= len;
            var s = (side - Vector3.Dot(side, f) * f).normalized;
            var rot = Quaternion.LookRotation(f, Vector3.Cross(f, s));
            k.Add(BoxMesh(), Matrix4x4.TRS((a + b) / 2f, rot, new Vector3(width, thick, len)), m);
        }

        static void Beam(Kit k, Vector3 a, Vector3 b, float thick, Material m)
        {
            var f = (b - a).normalized;
            var side = Mathf.Abs(f.y) > 0.9f ? Vector3.right : Vector3.Cross(Vector3.up, f);
            Slab(k, a, b, side, thick, thick, m);
        }

        /// <summary>A draped ground overlay (mulch) inside a closed outline, with a short skirt so the edge never shows a gap.</summary>
        static void Overlay(Kit k, List<Vector2> poly, Material m, float lift = 0.045f)
        {
            poly = Subdivide(poly, 0.35f);
            var c = Vector2.zero; foreach (var p in poly) c += p; c /= poly.Count;
            var mb = new MB();
            int ci = mb.Add(new Vector3(c.x, Ground(c.x, c.y) + lift + 0.03f, c.y));
            const int rings = 4;
            var idx = new int[rings + 1, poly.Count];
            for (int r = 1; r <= rings; r++)
                for (int i = 0; i < poly.Count; i++)
                {
                    float t = r / (float)rings; var p = Vector2.Lerp(c, poly[i], t);
                    idx[r, i] = mb.Add(new Vector3(p.x, Ground(p.x, p.y) + lift + 0.03f * (1f - t), p.y));
                }
            for (int i = 0; i < poly.Count; i++)
            {
                var p = poly[i]; idx[0, i] = mb.Add(new Vector3(p.x, Ground(p.x, p.y) - 0.06f, p.y));
            }
            int n = poly.Count;
            for (int i = 0; i < n; i++)
            {
                int j = (i + 1) % n;
                mb.Tri(ci, idx[1, i], idx[1, j], Vector3.up);
                for (int r = 1; r < rings; r++) mb.Quad(idx[r, i], idx[r, j], idx[r + 1, j], idx[r + 1, i], Vector3.up);
                var e = poly[j] - poly[i]; var outward = new Vector3(e.y, 0f, -e.x);
                if (Vector3.Dot(outward, new Vector3(poly[i].x - c.x, 0f, poly[i].y - c.y)) < 0f) outward = -outward;
                mb.Quad(idx[rings, i], idx[rings, j], idx[0, j], idx[0, i], outward);
            }
            k.Add(mb.ToMesh("Overlay"), Matrix4x4.identity, m);
        }

        static List<Vector2> Chaikin(List<Vector2> p, int iterations)
        {
            for (int it = 0; it < iterations; it++)
            {
                var q = new List<Vector2>(p.Count * 2);
                for (int i = 0; i < p.Count; i++)
                {
                    var a = p[i]; var b = p[(i + 1) % p.Count];
                    q.Add(Vector2.Lerp(a, b, 0.25f)); q.Add(Vector2.Lerp(a, b, 0.75f));
                }
                p = q;
            }
            return p;
        }

        static List<Vector2> Subdivide(List<Vector2> p, float maxLen)
        {
            var q = new List<Vector2>();
            for (int i = 0; i < p.Count; i++)
            {
                var a = p[i]; var b = p[(i + 1) % p.Count];
                int n = Mathf.Max(1, Mathf.CeilToInt(Vector2.Distance(a, b) / maxLen));
                for (int s = 0; s < n; s++) q.Add(Vector2.Lerp(a, b, s / (float)n));
            }
            return q;
        }

        static bool PointInPoly(Vector2 p, Vector2[] poly)
        {
            bool inside = false;
            for (int i = 0, j = poly.Length - 1; i < poly.Length; j = i++)
                if ((poly[i].y > p.y) != (poly[j].y > p.y) &&
                    p.x < (poly[j].x - poly[i].x) * (p.y - poly[i].y) / (poly[j].y - poly[i].y) + poly[i].x)
                    inside = !inside;
            return inside;
        }

        static float Range(Random r, float a, float b) => a + (float)r.NextDouble() * (b - a);
        static float Jit(Random r, float amount) => Range(r, -amount, amount);

        // ------------------------------------------------------------------ shapes

        static Mesh Cached(string key, Func<MB> make)
        {
            if (!shapes.TryGetValue(key, out var m)) { m = make().ToMesh(key); shapes[key] = m; }
            return m;
        }

        static Mesh BoxMesh() => Cached("box", () =>
        {
            var mb = new MB();
            foreach (var n in new[] { Vector3.right, Vector3.left, Vector3.up, Vector3.down, Vector3.forward, Vector3.back })
            {
                var a = Mathf.Abs(n.y) > 0.5f ? Vector3.right : Vector3.up;
                var b = Vector3.Cross(n, a);
                var c = n * 0.5f;
                mb.Quad(mb.Add(c + (a + b) * 0.5f), mb.Add(c + (a - b) * 0.5f), mb.Add(c + (-a - b) * 0.5f), mb.Add(c + (-a + b) * 0.5f), n);
            }
            return mb;
        });

        /// <summary>Gable infill: ridge along local x, triangle in y-z, 1 m on each axis, base at y = 0.</summary>
        static Mesh Prism() => Cached("prism", () =>
        {
            var mb = new MB();
            foreach (float x in new[] { -0.5f, 0.5f })
                mb.Tri(mb.Add(new Vector3(x, 0f, -0.5f)), mb.Add(new Vector3(x, 0f, 0.5f)), mb.Add(new Vector3(x, 1f, 0f)), new Vector3(x, 0f, 0f));
            mb.Quad(mb.Add(new Vector3(-0.5f, 0f, -0.5f)), mb.Add(new Vector3(0.5f, 0f, -0.5f)), mb.Add(new Vector3(0.5f, 1f, 0f)), mb.Add(new Vector3(-0.5f, 1f, 0f)), new Vector3(0f, 0.5f, -1f));
            mb.Quad(mb.Add(new Vector3(-0.5f, 0f, 0.5f)), mb.Add(new Vector3(0.5f, 0f, 0.5f)), mb.Add(new Vector3(0.5f, 1f, 0f)), mb.Add(new Vector3(-0.5f, 1f, 0f)), new Vector3(0f, 0.5f, 1f));
            mb.Quad(mb.Add(new Vector3(-0.5f, 0f, -0.5f)), mb.Add(new Vector3(0.5f, 0f, -0.5f)), mb.Add(new Vector3(0.5f, 0f, 0.5f)), mb.Add(new Vector3(-0.5f, 0f, 0.5f)), Vector3.down);
            return mb;
        });

        /// <summary>Radius 1, from y = 0 to y = 1, smooth sides and flat caps.</summary>
        static Mesh Cylinder(int n) => Cached("cyl" + n, () =>
        {
            var mb = new MB();
            var bot = new int[n]; var top = new int[n];
            for (int i = 0; i < n; i++)
            {
                float a = 2f * Mathf.PI * i / n; var d = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a));
                bot[i] = mb.Add(d); top[i] = mb.Add(d + Vector3.up);
            }
            for (int i = 0; i < n; i++)
            {
                int j = (i + 1) % n; float a = 2f * Mathf.PI * (i + 0.5f) / n;
                mb.Quad(bot[i], bot[j], top[j], top[i], new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)));
            }
            int tc = mb.Add(Vector3.up);
            var cap = new int[n];
            for (int i = 0; i < n; i++) cap[i] = mb.Add(mb.v[top[i]]);
            for (int i = 0; i < n; i++) mb.Tri(tc, cap[i], cap[(i + 1) % n], Vector3.up);
            return mb;
        });

        /// <summary>Radius 1 at y = 0, apex at y = 1, with a base.</summary>
        static Mesh Cone(int n) => Cached("cone" + n, () =>
        {
            var mb = new MB();
            var ring = new int[n]; var baseRing = new int[n];
            for (int i = 0; i < n; i++)
            {
                float a = 2f * Mathf.PI * i / n; var d = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a));
                ring[i] = mb.Add(d); baseRing[i] = mb.Add(d);
            }
            int apex = mb.Add(Vector3.up), bc = mb.Add(Vector3.zero);
            for (int i = 0; i < n; i++)
            {
                int j = (i + 1) % n; float a = 2f * Mathf.PI * (i + 0.5f) / n;
                mb.Tri(ring[i], ring[j], apex, new Vector3(Mathf.Cos(a), 0.5f, Mathf.Sin(a)));
                mb.Tri(bc, baseRing[i], baseRing[j], Vector3.down);
            }
            return mb;
        });

        /// <summary>Unit icosphere, smooth.</summary>
        static Mesh Ico(int sub) => Cached("ico" + sub, () =>
        {
            float t = (1f + Mathf.Sqrt(5f)) / 2f;
            var v = new List<Vector3> {
                new Vector3(-1, t, 0), new Vector3(1, t, 0), new Vector3(-1, -t, 0), new Vector3(1, -t, 0),
                new Vector3(0, -1, t), new Vector3(0, 1, t), new Vector3(0, -1, -t), new Vector3(0, 1, -t),
                new Vector3(t, 0, -1), new Vector3(t, 0, 1), new Vector3(-t, 0, -1), new Vector3(-t, 0, 1) };
            for (int i = 0; i < v.Count; i++) v[i] = v[i].normalized;
            var f = new List<int> { 0,11,5, 0,5,1, 0,1,7, 0,7,10, 0,10,11, 1,5,9, 5,11,4, 11,10,2, 10,7,6, 7,1,8,
                                    3,9,4, 3,4,2, 3,2,6, 3,6,8, 3,8,9, 4,9,5, 2,4,11, 6,2,10, 8,6,7, 9,8,1 };
            for (int s = 0; s < sub; s++)
            {
                var mid = new Dictionary<long, int>();
                int Mid(int a, int b)
                {
                    long key = a < b ? ((long)a << 32) | (uint)b : ((long)b << 32) | (uint)a;
                    if (!mid.TryGetValue(key, out int m)) { m = v.Count; v.Add(((v[a] + v[b]) / 2f).normalized); mid[key] = m; }
                    return m;
                }
                var nf = new List<int>(f.Count * 4);
                for (int i = 0; i < f.Count; i += 3)
                {
                    int a = f[i], b = f[i + 1], c = f[i + 2], ab = Mid(a, b), bc = Mid(b, c), ca = Mid(c, a);
                    nf.AddRange(new[] { a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca });
                }
                f = nf;
            }
            var mb = new MB();
            foreach (var p in v) mb.Add(p);
            for (int i = 0; i < f.Count; i += 3) mb.Tri(f[i], f[i + 1], f[i + 2], (v[f[i]] + v[f[i + 1]] + v[f[i + 2]]) / 3f);
            return mb;
        });

        static void SaveMesh(Mesh m, string name)
        {
            string path = $"{Gen}/Meshes/{name}.asset";
            AssetDatabase.DeleteAsset(path);
            AssetDatabase.CreateAsset(m, path);
        }

        // ------------------------------------------------------------------ mesh builder and per-material combiner

        /// <summary>Triangle list builder. Every face is wound so that it faces along the hint direction.</summary>
        class MB
        {
            public readonly List<Vector3> v = new List<Vector3>();
            readonly List<int> t = new List<int>();
            public int Add(Vector3 p) { v.Add(p); return v.Count - 1; }
            public void Tri(int a, int b, int c, Vector3 hint)
            {
                if (Vector3.Dot(Vector3.Cross(v[b] - v[a], v[c] - v[a]), hint) < 0f) (b, c) = (c, b);
                t.Add(a); t.Add(b); t.Add(c);
            }
            public void Quad(int a, int b, int c, int d, Vector3 hint) { Tri(a, b, c, hint); Tri(a, c, d, hint); }
            public Mesh ToMesh(string name)
            {
                var m = new Mesh { name = name, indexFormat = v.Count > 65000 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
                m.SetVertices(v); m.SetTriangles(t, 0);
                m.RecalculateNormals(); m.RecalculateBounds();
                return m;
            }
        }

        /// <summary>Collects meshes per material and writes one combined mesh, and one renderer, per material.</summary>
        class Kit
        {
            readonly string group;
            readonly Dictionary<Material, List<CombineInstance>> parts = new Dictionary<Material, List<CombineInstance>>();
            public Kit(string group) { this.group = group; }

            public void Add(Mesh mesh, Matrix4x4 xf, Material mat)
            {
                if (!parts.TryGetValue(mat, out var list)) parts[mat] = list = new List<CombineInstance>();
                list.Add(new CombineInstance { mesh = mesh, transform = xf });
            }

            public void Flush(Transform parent)
            {
                foreach (var kv in parts)
                {
                    string name = $"{group} - {kv.Key.name}";
                    // Choose the index format before combining: changing it afterwards drops the triangles.
                    int verts = kv.Value.Sum(ci => ci.mesh.vertexCount);
                    var mesh = new Mesh { name = name, indexFormat = verts > 65000 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
                    mesh.CombineMeshes(kv.Value.ToArray(), true, true);
                    mesh.RecalculateNormals();
                    ProjectUVs(mesh, 1.6f);
                    mesh.RecalculateBounds();
                    SaveMesh(mesh, name.Replace(" ", ""));
                    var go = new GameObject(name);
                    go.transform.SetParent(parent, false);
                    go.AddComponent<MeshFilter>().sharedMesh = mesh;
                    var mr = go.AddComponent<MeshRenderer>(); mr.sharedMaterial = kv.Key;
                    mr.shadowCastingMode = kv.Key == glass ? ShadowCastingMode.Off : ShadowCastingMode.On;
                    go.isStatic = true;
                }
                parts.Clear();
            }

            /// <summary>Box-projected UVs in world space, so the paint texture has the same scale on everything.</summary>
            static void ProjectUVs(Mesh mesh, float tile)
            {
                var p = mesh.vertices; var n = mesh.normals; var uv = new Vector2[p.Length];
                for (int i = 0; i < p.Length; i++)
                {
                    var a = new Vector3(Mathf.Abs(n[i].x), Mathf.Abs(n[i].y), Mathf.Abs(n[i].z));
                    uv[i] = (a.y >= a.x && a.y >= a.z ? new Vector2(p[i].x, p[i].z) : a.x >= a.z ? new Vector2(p[i].z, p[i].y) : new Vector2(p[i].x, p[i].y)) / tile;
                }
                mesh.uv = uv;
            }
        }

        // ------------------------------------------------------------------ height field

        /// <summary>
        /// The terrain grid with heights under trees, buildings, beds and the hedge replaced by a smooth fill from the
        /// surrounding open ground, so the stylized ground is bare and every object can sit on it.
        /// </summary>
        class Field
        {
            public readonly int W, H;
            public readonly Vector2[] xz;
            public readonly float[] raw, y;
            public readonly int[] cls;
            public readonly int FilledCount;
            readonly Vector2 o, dc, dr;
            readonly float det;

            public Field(GardenWorldData data)
            {
                var t = data.terrain;
                W = t.width; H = t.height;
                int n = W * H;
                xz = new Vector2[n]; raw = new float[n]; y = new float[n]; cls = new int[n];
                for (int i = 0; i < n; i++) { xz[i] = new Vector2(t.vertices[3 * i], t.vertices[3 * i + 2]); raw[i] = t.vertices[3 * i + 1]; }
                foreach (var part in t.parts)
                    if (part.cls != 0) foreach (int i in part.triangles) cls[i] = part.cls;
                o = xz[0]; dc = xz[1] - xz[0]; dr = xz[W] - xz[0];
                det = dc.x * dr.y - dc.y * dr.x;

                var unknown = new bool[n];
                var house = HouseCorners();
                for (int i = 0; i < n; i++)
                    unknown[i] = cls[i] != 0 || Footprint(xz[i], data) || PointInPoly(xz[i], house);

                // Least-squares plane through the open ground as the starting guess.
                double s1 = 0, sx = 0, sz = 0, sxx = 0, sxz = 0, szz = 0, sy = 0, sxy = 0, szy = 0;
                for (int i = 0; i < n; i++)
                {
                    if (unknown[i]) continue;
                    double X = xz[i].x, Z = xz[i].y, Y = raw[i];
                    s1++; sx += X; sz += Z; sxx += X * X; sxz += X * Z; szz += Z * Z; sy += Y; sxy += X * Y; szy += Z * Y;
                }
                var p = Solve3(new[,] { { s1, sx, sz }, { sx, sxx, sxz }, { sz, sxz, szz } }, new[] { sy, sxy, szy });
                var holes = new List<int>();
                for (int i = 0; i < n; i++)
                {
                    if (unknown[i]) { y[i] = (float)(p[0] + p[1] * xz[i].x + p[2] * xz[i].y); holes.Add(i); }
                    else y[i] = raw[i];
                }
                FilledCount = holes.Count;

                // Relax the holes towards the surrounding ground (Laplace fill).
                for (int pass = 0; pass < 600; pass++)
                    foreach (int i in holes)
                    {
                        int r = i / W, c = i % W; float sum = 0f; int k = 0;
                        if (c > 0) { sum += y[i - 1]; k++; }
                        if (c < W - 1) { sum += y[i + 1]; k++; }
                        if (r > 0) { sum += y[i - W]; k++; }
                        if (r < H - 1) { sum += y[i + W]; k++; }
                        y[i] = sum / k;
                    }
                // Two light blurs to take the scanner noise out of the lawn.
                var tmp = new float[n];
                for (int pass = 0; pass < 2; pass++)
                {
                    for (int r = 0; r < H; r++)
                        for (int c = 0; c < W; c++)
                        {
                            float sum = 0f; int k = 0;
                            for (int dr2 = -1; dr2 <= 1; dr2++)
                                for (int dc2 = -1; dc2 <= 1; dc2++)
                                {
                                    int rr = r + dr2, cc = c + dc2;
                                    if (rr < 0 || rr >= H || cc < 0 || cc >= W) continue;
                                    sum += y[rr * W + cc]; k++;
                                }
                            tmp[r * W + c] = sum / k;
                        }
                    Array.Copy(tmp, y, n);
                }
            }

            static bool Footprint(Vector2 p, GardenWorldData data)
            {
                bool In(float x0, float x1, float z0, float z1) => p.x >= x0 && p.x <= x1 && p.y >= z0 && p.y <= z1;
                if (In(14.0f, 18.9f, 13.1f, 16.9f)) return true;   // shed
                if (In(8.5f, 11.3f, 13.6f, 17.3f)) return true;    // greenhouse
                if (In(-9.9f, -8.1f, 8.4f, 11.4f)) return true;    // compost bins
                if (In(-8.2f, 8.9f, 16.0f, 18.0f)) return true;    // back border
                if (In(-11f, 19.5f, 17.6f, 18.7f)) return true;    // fence
                if (p.x > -8.5f && p.x < 6.5f && Mathf.Abs(p.y - (8.65f - 0.0409f * p.x)) < 0.8f) return true; // holly hedge
                foreach (var b in data.beds)
                    if (In(b.pos[0] - b.w / 2f - 0.3f, b.pos[0] + b.w / 2f + 0.3f, b.pos[2] - b.l / 2f - 0.3f, b.pos[2] + b.l / 2f + 0.3f)) return true;
                return false;
            }

            static double[] Solve3(double[,] a, double[] b)
            {
                double D(double[,] m) =>
                    m[0, 0] * (m[1, 1] * m[2, 2] - m[1, 2] * m[2, 1]) - m[0, 1] * (m[1, 0] * m[2, 2] - m[1, 2] * m[2, 0]) + m[0, 2] * (m[1, 0] * m[2, 1] - m[1, 1] * m[2, 0]);
                double d = D(a);
                var r = new double[3];
                for (int k = 0; k < 3; k++)
                {
                    var m = (double[,])a.Clone();
                    for (int i = 0; i < 3; i++) m[i, k] = b[i];
                    r[k] = Math.Abs(d) < 1e-9 ? 0 : D(m) / d;
                }
                return r;
            }

            public float At(float x, float z)
            {
                var q = new Vector2(x, z) - o;
                float c = (q.x * dr.y - q.y * dr.x) / det, r = (dc.x * q.y - dc.y * q.x) / det;
                c = Mathf.Clamp(c, 0f, W - 1.001f); r = Mathf.Clamp(r, 0f, H - 1.001f);
                int c0 = (int)c, r0 = (int)r; float fc = c - c0, fr = r - r0;
                int i = r0 * W + c0;
                return Mathf.Lerp(Mathf.Lerp(y[i], y[i + 1], fc), Mathf.Lerp(y[i + W], y[i + W + 1], fc), fr);
            }
        }
    }
}
