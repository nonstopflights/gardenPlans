using UnityEngine;

namespace Garden
{
    /// <summary>A raised bed's footprint from the measured plan. Drawn in the Scene view; invisible in play.</summary>
    public class BedMarker : MonoBehaviour
    {
        public string bedId;
        [Tooltip("Across the rows (u axis), metres.")] public float width = 1.3f;
        [Tooltip("Along the bed (v axis), metres.")] public float length = 2.4f;
        public bool round;

        void OnDrawGizmos()
        {
            Gizmos.color = new Color(0.9f, 0.6f, 0.2f, 0.9f);
            Gizmos.matrix = transform.localToWorldMatrix;
            Gizmos.DrawWireCube(Vector3.zero, new Vector3(width, 0.7f, length));
        }
    }
}
