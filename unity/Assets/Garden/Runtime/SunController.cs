using System;
using UnityEngine;
#if ENABLE_INPUT_SYSTEM
using UnityEngine.InputSystem;
#endif

namespace Garden
{
    /// <summary>
    /// Points the directional light at the real sun for the garden's location, date and local time.
    /// In Play mode: [ and ] move the clock, comma and period move the date.
    /// </summary>
    [ExecuteAlways]
    [RequireComponent(typeof(Light))]
    public class SunController : MonoBehaviour
    {
        [Header("Place")]
        public double latitude = 39.932;
        public double longitude = -76.280;
        [Tooltip("Compass bearing of the bed rows (the scan's u axis).")]
        public float uBearing = GardenFrame.UBearing;

        [Header("When (US Eastern local time)")]
        public int year = 2026;
        [Range(1, 12)] public int month = 6;
        [Range(1, 31)] public int day = 21;
        [Range(4f, 21f)] public float hour = 9f;

        [Header("Light")]
        public float noonIntensity = 2f;
        public Color lowSunColor = new Color(1f, 0.72f, 0.48f);
        public Color highSunColor = new Color(1f, 0.96f, 0.89f);
        [Tooltip("Clock hours per second of play time while a time key is held.")]
        public float scrubHoursPerSecond = 2f;

        public SunMath.SunPosition Current { get; private set; }

        Light sun;

        void OnEnable() { sun = GetComponent<Light>(); Apply(); }
        void OnValidate() { if (isActiveAndEnabled) Apply(); }

        void Update()
        {
            if (Application.isPlaying)
            {
                float dir = 0f; int dayStep = 0;
#if ENABLE_INPUT_SYSTEM
                var k = Keyboard.current;
                if (k != null)
                {
                    if (k.leftBracketKey.isPressed) dir -= 1f;
                    if (k.rightBracketKey.isPressed) dir += 1f;
                    if (k.commaKey.wasPressedThisFrame) dayStep -= 1;
                    if (k.periodKey.wasPressedThisFrame) dayStep += 1;
                }
#else
                if (Input.GetKey(KeyCode.LeftBracket)) dir -= 1f;
                if (Input.GetKey(KeyCode.RightBracket)) dir += 1f;
                if (Input.GetKeyDown(KeyCode.Comma)) dayStep -= 1;
                if (Input.GetKeyDown(KeyCode.Period)) dayStep += 1;
#endif
                if (dir != 0f) hour = Mathf.Clamp(hour + dir * scrubHoursPerSecond * Time.deltaTime, 4f, 21f);
                if (dayStep != 0) StepDays(dayStep);
            }
            Apply();
        }

        public void StepDays(int days)
        {
            var d = SafeDate().AddDays(days);
            year = d.Year; month = d.Month; day = d.Day;
        }

        DateTime SafeDate()
        {
            int y = Mathf.Clamp(year, 1900, 2100), m = Mathf.Clamp(month, 1, 12);
            return new DateTime(y, m, Mathf.Clamp(day, 1, DateTime.DaysInMonth(y, m)));
        }

        public void Apply()
        {
            if (sun == null) sun = GetComponent<Light>();
            var d = SafeDate();
            var p = SunMath.SolarPosition(SunMath.LocalToUtcMs(d.Year, d.Month, d.Day, hour), latitude, longitude);
            Current = p;

            float alt = (float)p.Altitude * Mathf.Deg2Rad;
            Vector3 toSun = GardenFrame.Horizontal((float)p.Azimuth, uBearing) * Mathf.Cos(alt) + Vector3.up * Mathf.Sin(alt);
            transform.rotation = Quaternion.LookRotation(-toSun, Vector3.up);

            float a = (float)p.Altitude;
            sun.intensity = a <= 0f ? 0f : noonIntensity * Mathf.Clamp01(a / 12f);
            sun.color = Color.Lerp(lowSunColor, highSunColor, Mathf.Clamp01(a / 30f));
        }
    }
}
