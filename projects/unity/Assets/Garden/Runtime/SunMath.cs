using System;

namespace Garden
{
    /// <summary>
    /// C# port of projects/site/sun.js in gardenPlans: NOAA solar position (checked there against pvlib to 0.01°)
    /// and US Eastern daylight-saving rules. Keep the two in step.
    /// </summary>
    public static class SunMath
    {
        const double Rad = Math.PI / 180.0, Deg = 180.0 / Math.PI;
        static readonly DateTime Epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);

        public struct SunPosition
        {
            public double Altitude;   // degrees above the horizon, refraction included
            public double Azimuth;    // compass bearing, degrees clockwise from true north
        }

        public static SunPosition SolarPosition(double utcMs, double lat, double lon)
        {
            double jd = utcMs / 86400000.0 + 2440587.5, T = (jd - 2451545.0) / 36525.0;
            double L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360.0;
            double M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
            double e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
            double C = Math.Sin(M * Rad) * (1.914602 - T * (0.004817 + 0.000014 * T))
                     + Math.Sin(2 * M * Rad) * (0.019993 - 0.000101 * T)
                     + Math.Sin(3 * M * Rad) * 0.000289;
            double trueLong = L0 + C, omega = 125.04 - 1934.136 * T;
            double lambda = trueLong - 0.00569 - 0.00478 * Math.Sin(omega * Rad);
            double eps0 = 23 + (26 + ((21.448 - T * (46.815 + T * (0.00059 - T * 0.001813)))) / 60) / 60;
            double eps = eps0 + 0.00256 * Math.Cos(omega * Rad);
            double decl = Math.Asin(Math.Sin(eps * Rad) * Math.Sin(lambda * Rad));
            double y = Math.Pow(Math.Tan(eps * Rad / 2), 2);
            double eqt = 4 * Deg * (y * Math.Sin(2 * L0 * Rad) - 2 * e * Math.Sin(M * Rad)
                       + 4 * e * y * Math.Sin(M * Rad) * Math.Cos(2 * L0 * Rad)
                       - 0.5 * y * y * Math.Sin(4 * L0 * Rad) - 1.25 * e * e * Math.Sin(2 * M * Rad));
            double minutesUtc = ((utcMs / 60000.0) % 1440 + 1440) % 1440;
            double tst = (minutesUtc + eqt + 4 * lon) % 1440; if (tst < 0) tst += 1440;
            double ha = tst / 4 - 180; if (ha < -180) ha += 360;
            double cz = Math.Sin(lat * Rad) * Math.Sin(decl) + Math.Cos(lat * Rad) * Math.Cos(decl) * Math.Cos(ha * Rad);
            double zen = Math.Acos(Math.Max(-1, Math.Min(1, cz)));
            double alt = 90 - zen * Deg;
            double te = Math.Tan(alt * Rad), r;
            if (alt > 85) r = 0;
            else if (alt > 5) r = 58.1 / te - 0.07 / Math.Pow(te, 3) + 0.000086 / Math.Pow(te, 5);
            else if (alt > -0.575) r = 1735 + alt * (-518.2 + alt * (103.4 + alt * (-12.79 + alt * 0.711)));
            else r = -20.772 / te;
            alt += r / 3600;
            double az = Math.Acos(Math.Max(-1, Math.Min(1,
                (Math.Sin(lat * Rad) * Math.Cos(zen) - Math.Sin(decl)) / (Math.Cos(lat * Rad) * Math.Sin(zen))))) * Deg;
            az = ha > 0 ? (az + 180) % 360 : (540 - az) % 360;
            return new SunPosition { Altitude = alt, Azimuth = az };
        }

        /// <summary>US Eastern offset for a local date: DST from the 2nd Sunday of March to the 1st Sunday of November.</summary>
        public static int EasternOffsetHours(int year, int month, int day)
        {
            int NthSunday(int mo, int n)
            {
                int first = (int)new DateTime(year, mo, 1).DayOfWeek; // Sunday = 0
                return 1 + ((7 - first) % 7) + 7 * (n - 1);
            }
            int md = month * 100 + day, start = 300 + NthSunday(3, 2), end = 1100 + NthSunday(11, 1);
            return (md >= start && md < end) ? -4 : -5;
        }

        public static double LocalToUtcMs(int year, int month, int day, double localHours)
        {
            int off = EasternOffsetHours(year, month, day);
            double midnightUtcMs = (new DateTime(year, month, day, 0, 0, 0, DateTimeKind.Utc) - Epoch).TotalMilliseconds;
            return midnightUtcMs + (localHours - off) * 3600000.0;
        }
    }
}
