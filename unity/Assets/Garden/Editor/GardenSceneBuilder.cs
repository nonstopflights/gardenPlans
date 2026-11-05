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
    /// Builds Assets/Garden/Scenes/GardenWalk.unity from garden_world.json and the traced plan: a stylized garden
    /// (see GardenStyle), the scan as a hidden reference layer, the real sun, the player and the visual baseline.
    /// Writes a report and two reference renders to Logs/ (outside Assets, not committed).
    /// </summary>
    public static class GardenSceneBuilder
    {
        public const string Root = "Assets/Garden";
        public const string ScenePath = Root + "/Scenes/GardenWalk.unity";
        const string ScanPath = Root + "/Scan/garden_scan.gltf";
        const string DataPath = Root + "/Data/garden_world.json";
        public const string GenDir = Root + "/Generated";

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
            if (!AssetDatabase.IsValidFolder(Root + "/Scenes")) AssetDatabase.CreateFolder(Root, "Scenes");
            // Everything under Generated is rebuilt from scratch each time.
            if (AssetDatabase.IsValidFolder(GenDir)) AssetDatabase.DeleteAsset(GenDir);
            AssetDatabase.CreateFolder(Root, "Generated");
            AssetDatabase.CreateFolder(GenDir, "Materials");
            AssetDatabase.CreateFolder(GenDir, "Meshes");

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

            // ---- the stylized garden: ground, beds, structures, borders and trees, all from the data and the traced plan
            var garden = GardenStyle.Build(data, litShader, log, out var groundCollider);

            // ---- the scan, kept as a hidden reference layer (T in Play mode, or tick it on in the Hierarchy)
            var reference = new GameObject("Reference");
            var scan = (GameObject)PrefabUtility.InstantiatePrefab(scanAsset);
            scan.name = "Scan (reference)";
            scan.transform.SetParent(reference.transform, true);
            foreach (var mr in scan.GetComponentsInChildren<MeshRenderer>()) mr.shadowCastingMode = ShadowCastingMode.Off;
            scan.SetActive(false);
            var toggle = reference.AddComponent<ScanToggle>();
            toggle.scan = scan; toggle.hideWhileScanShown = new[] { garden };
            log.AppendLine($"scan: kept as a hidden reference ({scan.GetComponentsInChildren<MeshFilter>(true).Length} parts, no colliders); T toggles it in Play mode");

            // ---- sun and sky
            var light = Object.FindFirstObjectByType<Light>();
            if (light == null) light = new GameObject("Sun").AddComponent<Light>();
            light.name = "Sun"; light.type = LightType.Directional; light.shadows = LightShadows.Soft; light.shadowStrength = 0.85f;
            var sun = light.gameObject.AddComponent<SunController>();
            sun.latitude = data.latitude; sun.longitude = data.longitude; sun.uBearing = data.uBearing; sun.Apply();
            log.AppendLine($"sun on {sun.year}-{sun.month:00}-{sun.day:00} {sun.hour:0.0}h: altitude {sun.Current.Altitude:0.0}°, azimuth {sun.Current.Azimuth:0.0}°, light forward {light.transform.forward}");
            RenderSettings.ambientMode = AmbientMode.Trilight;
            RenderSettings.ambientSkyColor = Palette.AmbientSky;
            RenderSettings.ambientEquatorColor = Palette.AmbientMid;
            RenderSettings.ambientGroundColor = Palette.AmbientFloor;
            RenderSettings.fog = true; RenderSettings.fogMode = FogMode.Linear;
            RenderSettings.fogStartDistance = 60f; RenderSettings.fogEndDistance = 220f;
            RenderSettings.fogColor = Palette.Horizon;
            RenderSettings.sun = light;
            var skyShader = Shader.Find("Skybox/Procedural");
            if (skyShader != null)
            {
                var sky = new Material(skyShader) { name = "GardenSky" };
                sky.SetColor("_SkyTint", Palette.SkyTint);
                sky.SetColor("_GroundColor", Palette.SkyGround);
                sky.SetFloat("_Exposure", 1.2f);
                sky.SetFloat("_AtmosphereThickness", 0.85f);
                sky.SetFloat("_SunSize", 0.035f);
                AssetDatabase.CreateAsset(sky, GenDir + "/Materials/GardenSky.mat");
                RenderSettings.skybox = sky;
            }
            else Debug.LogWarning("[Garden] Skybox/Procedural shader not found; keeping the default sky.");

            // ---- post-processing
            var volGo = new GameObject("Global Volume");
            var vol = volGo.AddComponent<Volume>(); vol.isGlobal = true;
            vol.sharedProfile = BuildProfile();

            // ---- player
            var spawn = new Vector3(data.spawn[0], 0f, data.spawn[2]);
            Physics.SyncTransforms();
            float ground = GroundAt(spawn, new List<Collider> { groundCollider }, out bool hitGround);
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
            log.AppendLine("shadows: cast by the stylized geometry (the scan is hidden and casts none)");

            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            AssetDatabase.SaveAssets();
            log.AppendLine("scene saved: " + ScenePath);

            // ---- reference renders for checking the build
            Directory.CreateDirectory("Logs");
            Capture(cam, "Logs/garden_view.png", 1600, 900);
            CaptureOverview(cam, "Logs/garden_overview.png");
            CaptureTopDown(data, "Logs/garden_top.png");
            EditorSceneManager.SaveScene(scene, ScenePath); // the check render's temporary objects are gone; leave the scene clean
            log.AppendLine("renders: Logs/garden_view.png, Logs/garden_overview.png, Logs/garden_top.png");
        }

        /// <summary>A raised three-quarter view over the shed corner, looking across the whole yard.</summary>
        static void CaptureOverview(Camera eyes, string file)
        {
            var go = Object.Instantiate(eyes.gameObject);
            go.name = "OverviewCheck";
            Object.DestroyImmediate(go.GetComponent<AudioListener>());
            go.tag = "Untagged";
            var cam = go.GetComponent<Camera>();
            var from = new Vector3(19f, 5.5f, 5f);
            cam.transform.SetPositionAndRotation(from, Quaternion.LookRotation(new Vector3(4f, -1f, 14f) - from, Vector3.up));
            cam.fieldOfView = 58f;
            Capture(cam, file, 1600, 900);
            Object.DestroyImmediate(go);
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

        static VolumeProfile BuildProfile()
        {
            string path = GenDir + "/GardenVolume.asset";
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            AssetDatabase.CreateAsset(profile, path);
            var tone = profile.Add<Tonemapping>(true); tone.mode.Override(TonemappingMode.ACES);
            var bloom = profile.Add<Bloom>(true); bloom.intensity.Override(0.3f); bloom.threshold.Override(1.1f);
            var vig = profile.Add<Vignette>(true); vig.intensity.Override(0.22f); vig.smoothness.Override(0.4f);
            var col = profile.Add<ColorAdjustments>(true); col.postExposure.Override(0.1f); col.saturation.Override(8f); col.contrast.Override(5f);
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

        /// <summary>Top-down render with the measured bed outlines drawn over the stylized garden, to check that the two line up.</summary>
        static void CaptureTopDown(GardenWorldData data, string file)
        {
            var temp = new List<GameObject>();
            var unlit = Shader.Find("Universal Render Pipeline/Unlit");
            Material mark = unlit != null ? new Material(unlit) : null;
            if (mark != null) mark.SetColor("_BaseColor", Palette.Poppy);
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
