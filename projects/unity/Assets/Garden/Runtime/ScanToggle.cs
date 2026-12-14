using UnityEngine;
#if ENABLE_INPUT_SYSTEM
using UnityEngine.InputSystem;
#endif

namespace Garden
{
    /// <summary>
    /// Shows or hides the original LiDAR scan over the stylized garden. In Play mode, press T to toggle it.
    /// In the Editor, you can also tick the scan's GameObject on or off. The scan has no colliders, so it never
    /// changes where you can walk.
    /// </summary>
    public class ScanToggle : MonoBehaviour
    {
        public GameObject scan;
        [Tooltip("Hide the stylized garden while the scan is shown.")]
        public GameObject[] hideWhileScanShown;

        void Update()
        {
            bool pressed;
#if ENABLE_INPUT_SYSTEM
            pressed = Keyboard.current != null && Keyboard.current.tKey.wasPressedThisFrame;
#else
            pressed = Input.GetKeyDown(KeyCode.T);
#endif
            if (pressed) Set(!(scan && scan.activeSelf));
        }

        public void Set(bool showScan)
        {
            if (scan) scan.SetActive(showScan);
            if (hideWhileScanShown != null)
                foreach (var g in hideWhileScanShown) if (g) g.SetActive(!showScan);
        }
    }
}
