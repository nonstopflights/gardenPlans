using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace Garden.EditorTools
{
    /// <summary>
    /// Builds Assets/Garden/Scenes/GardenWalk.unity from the scan and garden_world.json:
    /// scan with colliders, surrounding terrain and trees, shadow casters, beds, real sun, player, and the visual baseline.
    /// Writes a report and two reference renders to Logs/ (outside Assets, not committed).
    /// </summary>
    public static class GardenSceneBuilder
    {
        public const string Root = "Assets/Garden";
        public const string ScenePath = Root + "/Scenes/GardenWalk.unity";
        const string ScanPath = Root + "/Scan/garden_scan.gltf";
        const string DataPath = Root + "/Data/garden_world.json";
        const string GenDir = Root + "/Generated";

        [MenuItem("Garden/Rebuild Walk Scene")]
        public static void Build()
        {
            var log = new StringBuilder();
            var errors = new List<string>();
            void OnLog(string msg, string stack, LogType type)
            {
                if (type == LogType.Error || type == LogType.Exception || type == LogType.Assert) errors.Add(msg);
            }
            Application.logMessageReceived += OnLog;
            try { BuildInternal(log); }
            catch (System.Exception e) { Debug.LogException(e); }
            finally
            {
                Application.logMessageReceived -= OnLog;
                log.AppendLine(errors.Count == 0 ? "errors: none" : "errors:\n  " + string.Join("\n  ", errors));
                Directory.CreateDirectory("Logs");
                File.WriteAllText("Logs/garden_build.txt", log.ToString());
                Debug.Log("[Garden] Build report written to Logs/garden_build.txt");
            }
        }

        static void BuildInternal(StringBuilder log)
        {
            foreach (var d in new[] { Root + "/Scenes", GenDir })
                if (!AssetDatabase.IsValidFolder(d)) AssetDatabase.CreateFolder(Root, Path.GetFileName(d));

            var data = JsonUtility.FromJson<GardenWorldData>(File.ReadAllText(DataPath));

            var scanAsset = AssetDatabase.LoadAssetAtPath<GameObject>(ScanPath);
            if (scanAsset == null)
            {
                AssetDatabase.ImportAsset(ScanPath, ImportAssetOptions.ForceUpdate);
                scanAsset = AssetDatabase.LoadAssetAtPath<GameObject>(ScanPath);
            }
            if (scanAsset == null) { Debug.LogError("[Garden] The scan did not import. Is glTFast (com.unity.cloud.gltfast) installed?"); return; }

            // Quality first: a tier can carry its own pipeline asset.
            QualitySettings.SetQualityLevel(QualitySettings.names.Length - 1, true);
            var rp = GraphicsSettings.currentRenderPipeline;
            log.AppendLine($"quality: {QualitySettings.names[QualitySettings.GetQualityLevel()]} | pipeline: {(rp ? rp.name : "none")}");
            if (rp is UniversalRenderPipelineAsset urp) { urp.shadowDistance = 120f; EditorUtility.SetDirty(urp); }
            var litShader = rp != null && rp.defaultMaterial != null ? rp.defaultMaterial.shader : null;
            if (litShader == null) { Debug.LogError("[Garden] No URP default material; is the project on URP?"); return; }

            var scene = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
            foreach (var c in Object.FindObjectsByType<Camera>(FindObjectsSortMode.None)) Object.DestroyImmediate(c.gameObject);
            foreach (var v in Object.FindObjectsByType<Volume>(FindObjectsSortMode.None)) Object.DestroyImmediate(v.gameObject);

            // ---- the scan
            var scan = (GameObject)PrefabUtility.InstantiatePrefab(scanAsset);
            scan.name = "Garden Scan";
            var scanColliders = new List<Collider>();
            foreach (var mf in scan.GetComponentsInChildren<MeshFilter>())
            {
                var mc = mf.gameObject.AddComponent<MeshCollider>(); mc.sharedMesh = mf.sharedMesh; scanColliders.Add(mc);
                var mr = mf.GetComponent<MeshRenderer>(); mr.shadowCastingMode = ShadowCastingMode.TwoSided; mr.receiveShadows = true;
            }
            log.AppendLine($"scan parts: {scanColliders.Count}, bounds {Bounds(scan)}");

            // ---- surroundings: terrain with the modelled trees, shadow-only casters, the tree by the shed
            var world = new GameObject("Surroundings");
            BuildTerrain(data, litShader, world.transform, log);
            BuildCasters(data, litShader, world.transform);
            BuildShedTree(data, litShader, world.transform);

            // ---- beds
            var beds = new GameObject("Beds");
            foreach (var b in data.beds)
            {
                var go = new GameObject("Bed " + b.id);
                go.transform.SetParent(beds.transform, false);
                go.transform.position = new Vector3(b.pos[0], b.pos[1] + 0.35f, b.pos[2]);
                var m = go.AddComponent<BedMarker>(); m.bedId = b.id; m.width = b.w; m.length = b.l; m.round = b.round;
            }

            // ---- sun and sky
            var light = Object.FindFirstObjectByType<Light>();
            if (light == null) light = new GameObject("Sun").AddComponent<Light>();
            light.name = "Sun"; light.type = LightType.Directional; light.shadows = LightShadows.Soft; light.shadowStrength = 0.9f;
            var sun = light.gameObject.AddComponent<SunController>();
            sun.latitude = data.latitude; sun.longitude = data.longitude; sun.uBearing = data.uBearing; sun.Apply();
            log.AppendLine($"sun on {sun.year}-{sun.month:00}-{sun.day:00} {sun.hour:0.0}h: altitude {sun.Current.Altitude:0.0}°, azimuth {sun.Current.Azimuth:0.0}°, light forward {light.transform.forward}");
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = new Color(0.78f, 0.84f, 0.92f);
            RenderSettings.ambientEquatorColor = new Color(0.58f, 0.63f, 0.56f);
            RenderSettings.ambientGroundColor = new Color(0.30f, 0.34f, 0.25f);
            RenderSettings.fog = true; RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogStartDistance = 90f; RenderSettings.fogEndDistance = 260f;
            RenderSettings.fogColor = new Color(0.87f, 0.90f, 0.92f);
            RenderSettings.sun = light;

            // ---- post-processing
            var volGo = new GameObject("Global Volume");
            var vol = volGo.AddComponent<Volume>(); vol.isGlobal = true;
            vol.sharedProfile = BuildProfile();

            // ---- player
            var spawn = new Vector3(data.spawn[0], 0f, data.spawn[2]);
            Physics.SyncTransforms();
            float ground = GroundAt(spawn, scanColliders, out bool hitGround);
            var player = new GameObject("Player");
            player.transform.position = new Vector3(spawn.x, ground + 0.05f, spawn.z);
            var look = new Vector3(data.spawnLookAt[0], 0f, data.spawnLookAt[2]) - spawn; look.y = 0f;
            player.transform.rotation = Quaternion.LookRotation(look.normalized, Vector3.up);
            var cc = player.AddComponent<CharacterController>();
            cc.height = 1.75f; cc.radius = 0.25f; cc.center = new Vector3(0f, 0.875f, 0f); cc.stepOffset = 0.3f; cc.slopeLimit = 50f;
            var eyes = new GameObject("Eyes"); eyes.tag = "MainCamera";
            eyes.transform.SetParent(player.transform, false); eyes.transform.localPosition = new Vector3(0f, 1.62f, 0f);
            var cam = eyes.AddComponent<Camera>(); cam.nearClipPlane = 0.05f; cam.farClipPlane = 800f; cam.fieldOfView = 62f;
            eyes.AddComponent<AudioListener>();
            var camData = cam.GetUniversalAdditionalCameraData();
            camData.renderPostProcessing = true;
            camData.antialiasing = AntialiasingMode.SubpixelMorphologicalAntiAliasing;
            var walker = player.AddComponent<FirstPersonWalker>(); walker.eyes = eyes.transform;
            log.AppendLine($"spawn ground hit: {hitGround}, player at {player.transform.position}, facing {player.transform.forward}");

            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            AssetDatabase.SaveAssets();
            log.AppendLine("scene saved: " + ScenePath);

            // ---- reference renders for checking the build
            Directory.CreateDirectory("Logs");
            Capture(cam, "Logs/garden_view.png", 1600, 900);
            CaptureTopDown(data, "Logs/garden_top.png");
            EditorSceneManager.SaveScene(scene, ScenePath); // the check render's temporary objects are gone; leave the scene clean
            log.AppendLine("renders: Logs/garden_view.png, Logs/garden_top.png");
        }

        static string Bounds(GameObject go)
        {
            var rs = go.GetComponentsInChildren<Renderer>(); if (rs.Length == 0) return "none";
            var b = rs[0].bounds; foreach (var r in rs) b.Encapsulate(r.bounds); return $"min {b.min} max {b.max}";
        }

        static float GroundAt(Vector3 p, List<Collider> colliders, out bool hit)
        {
            var ray = new Ray(new Vector3(p.x, 50f, p.z), Vector3.down);
            float best = float.NegativeInfinity; hit = false;
            foreach (var c in colliders)
                if (c.Raycast(ray, out var h, 200f) && h.point.y > best) { best = h.point.y; hit = true; }
            return hit ? best : 0f;
        }

        static Material SaveMaterial(Shader shader, string name, Color color, bool twoSided)
        {
            string path = $"{GenDir}/{name}.mat";
            AssetDatabase.DeleteAsset(path);
            var m = new Material(shader) { name = name };
            m.SetColor("_BaseColor", color);
            if (m.HasProperty("_Smoothness")) m.SetFloat("_Smoothness", 0.05f);
            if (twoSided && m.HasProperty("_Cull")) { m.SetFloat("_Cull", (float)CullMode.Off); m.doubleSidedGI = true; }
            AssetDatabase.CreateAsset(m, path);
            return m;
        }

        static void BuildTerrain(GardenWorldData data, Shader lit, Transform parent, StringBuilder log)
        {
            var t = data.terrain;
            var verts = new Vector3[t.vertices.Length / 3];
            for (int i = 0; i < verts.Length; i++) verts[i] = new Vector3(t.vertices[3 * i], t.vertices[3 * i + 1], t.vertices[3 * i + 2]);
            var mesh = new Mesh { name = "Garden Terrain", indexFormat = IndexFormat.UInt32 };
            mesh.vertices = verts;
            mesh.subMeshCount = t.parts.Length;
            for (int s = 0; s < t.parts.Length; s++) mesh.SetTriangles(t.parts[s].triangles, s);
            mesh.RecalculateNormals();
            float upness = mesh.normals.Sum(n => n.y);
            if (upness < 0f) // winding came out inverted; flip so the ground faces up
            {
                for (int s = 0; s < t.parts.Length; s++)
                {
                    var tri = mesh.GetTriangles(s);
                    for (int i = 0; i < tri.Length; i += 3) (tri[i + 1], tri[i + 2]) = (tri[i + 2], tri[i + 1]);
                    mesh.SetTriangles(tri, s);
                }
                mesh.RecalculateNormals();
            }
            mesh.RecalculateBounds();
            log.AppendLine($"terrain: {verts.Length} verts, {t.parts.Length} parts, winding {(upness < 0f ? "flipped" : "as written")}");
            string meshPath = GenDir + "/GardenTerrain.asset";
            AssetDatabase.DeleteAsset(meshPath); AssetDatabase.CreateAsset(mesh, meshPath);

            var go = new GameObject("Terrain and Trees");
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>();
            mr.sharedMaterials = t.parts.Select(p =>
            {
                ColorUtility.TryParseHtmlString(p.color, out var c);
                return SaveMaterial(lit, "Terrain_" + p.cls, c, false);
            }).ToArray();
            mr.shadowCastingMode = ShadowCastingMode.TwoSided;
            go.AddComponent<MeshCollider>().sharedMesh = mesh;
        }

        static void BuildCasters(GardenWorldData data, Shader lit, Transform parent)
        {
            var root = new GameObject("Shadow Casters (shed, back border)");
            root.transform.SetParent(parent, false);
            var mat = SaveMaterial(lit, "ShadowCaster", Color.gray, false);
            var rot = Quaternion.LookRotation(GardenFrame.North, Vector3.up);
            float s = data.casterSize;
            for (int i = 0; i + 3 < data.casters.Length; i += 4)
            {
                float x = data.casters[i], y = data.casters[i + 1], z = data.casters[i + 2], h = data.casters[i + 3];
                var box = GameObject.CreatePrimitive(PrimitiveType.Cube);
                Object.DestroyImmediate(box.GetComponent<Collider>());
                box.name = "Caster"; box.transform.SetParent(root.transform, false);
                box.transform.SetPositionAndRotation(new Vector3(x, y + h / 2f, z), rot);
                box.transform.localScale = new Vector3(s, h, s);
                var r = box.GetComponent<MeshRenderer>(); r.sharedMaterial = mat; r.shadowCastingMode = ShadowCastingMode.ShadowsOnly;
            }
        }

        static void BuildShedTree(GardenWorldData data, Shader lit, Transform parent)
        {
            var st = data.shedTree;
            var root = new GameObject("Tree by the shed (unconfirmed)"); root.transform.SetParent(parent, false);
            var crown = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            Object.DestroyImmediate(crown.GetComponent<Collider>());
            crown.name = "Crown"; crown.transform.SetParent(root.transform, false);
            crown.transform.position = new Vector3(st.crown[0], st.crown[1], st.crown[2]);
            crown.transform.localScale = new Vector3(st.crownScale[0], st.crownScale[1], st.crownScale[2]) * 2f; // sphere primitive is 1 m across
            crown.GetComponent<MeshRenderer>().sharedMaterial = SaveMaterial(lit, "TreeCrown", new Color32(0x5d, 0x7a, 0x44, 0xff), false);
            var trunk = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            trunk.name = "Trunk"; trunk.transform.SetParent(root.transform, false);
            trunk.transform.position = new Vector3(st.trunk[0], st.trunk[1], st.trunk[2]);
            trunk.transform.localScale = new Vector3(0.64f, st.trunkHeight / 2f, 0.64f); // cylinder primitive is 2 m tall
            trunk.GetComponent<MeshRenderer>().sharedMaterial = SaveMaterial(lit, "TreeTrunk", new Color32(0x5b, 0x4a, 0x3a, 0xff), false);
        }

        static VolumeProfile BuildProfile()
        {
            string path = GenDir + "/GardenVolume.asset";
            AssetDatabase.DeleteAsset(path);
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            AssetDatabase.CreateAsset(profile, path);
            var tone = profile.Add<Tonemapping>(true); tone.mode.Override(TonemappingMode.ACES);
            var bloom = profile.Add<Bloom>(true); bloom.intensity.Override(0.6f); bloom.threshold.Override(0.9f);
            var vig = profile.Add<Vignette>(true); vig.intensity.Override(0.22f); vig.smoothness.Override(0.4f);
            var col = profile.Add<ColorAdjustments>(true); col.postExposure.Override(0.15f); col.saturation.Override(6f);
            foreach (var c in profile.components) { c.hideFlags = HideFlags.HideInInspector | HideFlags.HideInHierarchy; AssetDatabase.AddObjectToAsset(c, profile); }
            EditorUtility.SetDirty(profile);
            return profile;
        }

        static void Capture(Camera cam, string file, int w, int h)
        {
            var rt = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            rt.Create();
            var req = new RenderPipeline.StandardRequest();
            if (RenderPipeline.SupportsRenderRequest(cam, req)) { req.destination = rt; RenderPipeline.SubmitRenderRequest(cam, req); }
            else { var prev = cam.targetTexture; cam.targetTexture = rt; cam.Render(); cam.targetTexture = prev; }
            var prevActive = RenderTexture.active; RenderTexture.active = rt;
            var tex = new Texture2D(w, h, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, w, h), 0, 0); tex.Apply();
            RenderTexture.active = prevActive;
            File.WriteAllBytes(file, tex.EncodeToPNG());
            Object.DestroyImmediate(tex); rt.Release(); Object.DestroyImmediate(rt);
        }

        /// <summary>Top-down render with the measured bed outlines drawn over the scan, to check that the two line up.</summary>
        static void CaptureTopDown(GardenWorldData data, string file)
        {
            var temp = new List<GameObject>();
            var unlit = Shader.Find("Universal Render Pipeline/Unlit");
            Material mark = unlit != null ? new Material(unlit) : null;
            if (mark != null) mark.SetColor("_BaseColor", new Color(1f, 0.35f, 0.1f));
            else Debug.LogWarning("[Garden] URP Unlit shader not found; top-down check render has no bed outlines.");
            if (mark != null)
                foreach (var b in data.beds)
                    foreach (var (dx, dz, sx, sz) in new[] { (-b.w / 2, 0f, 0.06f, b.l), (b.w / 2, 0f, 0.06f, b.l), (0f, -b.l / 2, b.w, 0.06f), (0f, b.l / 2, b.w, 0.06f) })
                    {
                        var e = GameObject.CreatePrimitive(PrimitiveType.Cube);
                        Object.DestroyImmediate(e.GetComponent<Collider>());
                        e.transform.position = new Vector3(b.pos[0] + dx, b.pos[1] + 1.2f, b.pos[2] + dz);
                        e.transform.localScale = new Vector3(sx, 0.02f, sz);
                        var r = e.GetComponent<MeshRenderer>(); r.sharedMaterial = mark; r.shadowCastingMode = ShadowCastingMode.Off;
                        temp.Add(e);
                    }
            var camGo = new GameObject("TopDownCheck"); temp.Add(camGo);
            var cam = camGo.AddComponent<Camera>();
            cam.orthographic = true; cam.orthographicSize = 9f;
            cam.transform.SetPositionAndRotation(new Vector3(5f, 40f, 13f), Quaternion.Euler(90f, 0f, 0f)); // +X right, +Z up in the image
            cam.nearClipPlane = 1f; cam.farClipPlane = 100f;
            Capture(cam, file, 1200, 1200);
            foreach (var g in temp) Object.DestroyImmediate(g);
            if (mark != null) Object.DestroyImmediate(mark);
        }
    }
}
