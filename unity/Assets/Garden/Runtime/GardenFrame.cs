using UnityEngine;

namespace Garden
{
    /// <summary>
    /// How the garden's survey frame maps into this scene.
    /// The scan's glTF axes are the bed-aligned frame: +x = u (bearing 133°, SE, along the rows),
    /// -z = v (bearing 43°, NE). glTFast mirrors X on import, so in Unity: u → -X, v → -Z.
    /// The scan sits unrotated; compass directions are computed from it.
    /// </summary>
    public static class GardenFrame
    {
        public const float UBearing = 133f;

        /// <summary>Unit horizontal vector pointing toward a compass bearing (degrees clockwise from true north).</summary>
        public static Vector3 Horizontal(float bearingDeg, float uBearing = UBearing)
        {
            float th = (bearingDeg - uBearing) * Mathf.Deg2Rad;
            return new Vector3(-Mathf.Cos(th), 0f, Mathf.Sin(th));
        }

        /// <summary>Scene position for bed-frame coordinates (metres).</summary>
        public static Vector3 FromUV(float u, float v, float y = 0f) => new Vector3(-u, y, -v);

        public static Vector3 North => Horizontal(0f);
    }
}
