import Foundation

/// Sun position and US Eastern time, ported from site/sun.js (NOAA General Solar Position
/// Calculations, with NOAA refraction). Tests compare it to values dumped from the JS
/// version by scripts/sun/fixture.js.
public enum SunEngine {
    public struct Position: Sendable, Equatable {
        /// Apparent altitude (refraction included) and azimuth from north, degrees.
        public let altitude: Double
        public let azimuth: Double
        public let declination: Double
        /// Equation of time, minutes.
        public let equationOfTime: Double
    }

    /// Altitude of the sun's centre when its upper limb touches the horizon.
    public static let limbAltitude = -0.2666

    private static let rad = Double.pi / 180, deg = 180 / Double.pi

    /// JS-style remainder (sign follows the dividend), to match sun.js exactly.
    private static func jsMod(_ a: Double, _ b: Double) -> Double { a.truncatingRemainder(dividingBy: b) }

    public static func position(utcMilliseconds utcMs: Double, latitude lat: Double, longitude lon: Double) -> Position {
        let jd = utcMs / 86_400_000 + 2_440_587.5, T = (jd - 2_451_545) / 36_525
        let L0 = jsMod(280.46646 + T * (36000.76983 + T * 0.0003032), 360)
        let M = 357.52911 + T * (35999.05029 - 0.0001537 * T)
        let e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T)
        let C = sin(M * rad) * (1.914602 - T * (0.004817 + 0.000014 * T))
            + sin(2 * M * rad) * (0.019993 - 0.000101 * T) + sin(3 * M * rad) * 0.000289
        let trueLong = L0 + C, omega = 125.04 - 1934.136 * T
        let lambda = trueLong - 0.00569 - 0.00478 * sin(omega * rad)
        let eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60
        let eps = eps0 + 0.00256 * cos(omega * rad)
        let decl = asin(sin(eps * rad) * sin(lambda * rad))
        let y = pow(tan(eps * rad / 2), 2)
        let eqt = 4 * deg * (y * sin(2 * L0 * rad) - 2 * e * sin(M * rad)
            + 4 * e * y * sin(M * rad) * cos(2 * L0 * rad)
            - 0.5 * y * y * sin(4 * L0 * rad) - 1.25 * e * e * sin(2 * M * rad))
        let minutesUTC = jsMod(jsMod(utcMs / 60_000, 1440) + 1440, 1440)
        var tst = jsMod(minutesUTC + eqt + 4 * lon, 1440)
        if tst < 0 { tst += 1440 }
        var ha = tst / 4 - 180
        if ha < -180 { ha += 360 }
        let cz = sin(lat * rad) * sin(decl) + cos(lat * rad) * cos(decl) * cos(ha * rad)
        let zen = acos(max(-1, min(1, cz)))
        var alt = 90 - zen * deg
        let te = tan(alt * rad)
        let r: Double
        if alt > 85 { r = 0 }
        else if alt > 5 { r = 58.1 / te - 0.07 / pow(te, 3) + 0.000086 / pow(te, 5) }
        else if alt > -0.575 { r = 1735 + alt * (-518.2 + alt * (103.4 + alt * (-12.79 + alt * 0.711))) }
        else { r = -20.772 / te }
        alt += r / 3600
        var az = acos(max(-1, min(1, (sin(lat * rad) * cos(zen) - sin(decl)) / (cos(lat * rad) * sin(zen))))) * deg
        az = ha > 0 ? jsMod(az + 180, 360) : jsMod(540 - az, 360)
        return Position(altitude: alt, azimuth: az, declination: decl * deg, equationOfTime: eqt)
    }

    public static func position(at date: Date, latitude: Double, longitude: Double) -> Position {
        position(utcMilliseconds: date.timeIntervalSince1970 * 1000, latitude: latitude, longitude: longitude)
    }

    // MARK: US Eastern time

    /// Days since 1970-01-01 for a proleptic Gregorian date (month 1-12).
    static func daysFromCivil(_ y: Int, _ m: Int, _ d: Int) -> Int {
        let y = m <= 2 ? y - 1 : y
        let era = (y >= 0 ? y : y - 399) / 400
        let yoe = y - era * 400
        let doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        return era * 146_097 + doe - 719_468
    }

    /// UTC offset in hours on a local date: -4 from the 2nd Sunday of March to the 1st
    /// Sunday of November, else -5. Daytime on the change day already uses the new offset.
    public static func easternOffsetHours(year y: Int, month m: Int, day d: Int) -> Double {
        func nthSunday(_ month: Int, _ n: Int) -> Int {
            let weekday = ((daysFromCivil(y, month, 1) % 7) + 7 + 4) % 7 // 1970-01-01 was a Thursday
            return 1 + (7 - weekday) % 7 + 7 * (n - 1)
        }
        let md = m * 100 + d
        return (md >= 300 + nthSunday(3, 2) && md < 1100 + nthSunday(11, 1)) ? -4 : -5
    }

    /// Local clock time (hours, may be fractional) on a local date → UTC milliseconds.
    public static func utcMilliseconds(year y: Int, month m: Int, day d: Int, localHours: Double) -> Double {
        Double(daysFromCivil(y, m, d)) * 86_400_000 + (localHours - easternOffsetHours(year: y, month: m, day: d)) * 3_600_000
    }

    public static func date(year y: Int, month m: Int, day d: Int, localHours: Double) -> Date {
        Date(timeIntervalSince1970: utcMilliseconds(year: y, month: m, day: d, localHours: localHours) / 1000)
    }

    /// Day of year, 1 = January 1.
    public static func dayOfYear(year y: Int, month m: Int, day d: Int) -> Int {
        daysFromCivil(y, m, d) - daysFromCivil(y, 1, 1) + 1
    }

    // MARK: Sunrise, noon, sunset

    public struct Day: Sendable, Equatable {
        /// Local clock hours.
        public let sunrise: Double
        public let noon: Double
        public let sunset: Double
        public var length: Double { sunset - sunrise }
    }

    public static func day(year y: Int, month m: Int, day d: Int, latitude lat: Double, longitude lon: Double) -> Day {
        func alt(_ h: Double) -> Double {
            position(utcMilliseconds: utcMilliseconds(year: y, month: m, day: d, localHours: h), latitude: lat, longitude: lon).altitude
        }
        // Solar noon: golden-section search for the highest altitude.
        var lo = 9.0, hi = 16.0
        for _ in 0..<80 {
            let a = lo + (hi - lo) * 0.382, b = lo + (hi - lo) * 0.618
            if -alt(a) < -alt(b) { hi = b } else { lo = a }
        }
        let noon = (lo + hi) / 2
        func crossing(_ from: Double, _ to: Double) -> Double {
            var lo = from, hi = to
            let rising = alt(lo) - limbAltitude < 0
            for _ in 0..<60 {
                let mid = (lo + hi) / 2
                if (alt(mid) - limbAltitude < 0) == rising { lo = mid } else { hi = mid }
            }
            return (lo + hi) / 2
        }
        return Day(sunrise: crossing(3, noon), noon: noon, sunset: crossing(noon, 22))
    }
}
