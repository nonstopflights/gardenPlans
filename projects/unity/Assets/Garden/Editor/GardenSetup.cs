using System;
using System.Linq;
using UnityEditor;
using UnityEditor.PackageManager;
using UnityEditor.PackageManager.Requests;
using UnityEngine;

namespace Garden.EditorTools
{
    /// <summary>
    /// First-open setup: installs the packages the garden needs (glTFast for the scan, Cinemachine for cameras),
    /// then builds the walk scene once. Safe to leave in place; it does nothing after the scene exists.
    /// </summary>
    [InitializeOnLoad]
    static class GardenSetup
    {
        static readonly string[] Packages = { "com.unity.cloud.gltfast", "com.unity.cinemachine" };
        const string Requested = "Garden.PackagesRequested";
        static AddAndRemoveRequest request;

        static GardenSetup() => EditorApplication.delayCall += Tick;

        static bool HasType(string fullName) =>
            AppDomain.CurrentDomain.GetAssemblies().Any(a => a.GetType(fullName, false) != null);

        static void Tick()
        {
            if (EditorApplication.isCompiling || EditorApplication.isUpdating || EditorApplication.isPlayingOrWillChangePlaymode)
            {
                EditorApplication.delayCall += Tick; return;
            }
            bool gltf = HasType("GLTFast.GltfImport"), cine = HasType("Unity.Cinemachine.CinemachineCamera");
            if (!gltf || !cine)
            {
                if (SessionState.GetBool(Requested, false)) return; // one request per Editor session
                SessionState.SetBool(Requested, true);
                Debug.Log("[Garden] Installing packages: " + string.Join(", ", Packages));
                request = Client.AddAndRemove(Packages, null);
                EditorApplication.update += WaitForPackages;
                return;
            }
            if (!System.IO.File.Exists(GardenSceneBuilder.ScenePath)) GardenSceneBuilder.Build();
        }

        static void WaitForPackages()
        {
            if (request == null || !request.IsCompleted) return;
            EditorApplication.update -= WaitForPackages;
            if (request.Status == StatusCode.Success)
                Debug.Log("[Garden] Packages installed: " + string.Join(", ", request.Result.Select(p => p.packageId)));
            else
                Debug.LogError("[Garden] Package install failed: " + request.Error?.message);
            request = null;
        }
    }
}
