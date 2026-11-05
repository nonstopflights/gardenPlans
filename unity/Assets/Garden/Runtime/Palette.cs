using UnityEngine;

namespace Garden
{
    /// <summary>
    /// The art bible, and the only place colours are defined. Every material, light tint, fog and sky colour in the
    /// walk scene comes from here.
    ///
    /// Style: a soft storybook garden. Chunky rounded primitives, flat matte colour with a little painted noise,
    ///        and only a few metal or glass surfaces that catch the light.
    /// Palette: Meadow, Fir, Loam, Zinc, Cedar, Linen, plus Poppy as the single accent.
    /// Mood: a quiet early-summer morning in a well-kept backyard. Warm low sun, cool long shadows.
    /// </summary>
    public static class Palette
    {
        public static readonly Color Meadow = Hex(0x8DAA5E); // lawn, light foliage
        public static readonly Color Fir    = Hex(0x3E6A4A); // hedges, conifers, deep foliage
        public static readonly Color Loam   = Hex(0x6B4B36); // soil, mulch, bark
        public static readonly Color Zinc   = Hex(0xA9BCC4); // galvanized tanks, sky and fog tint
        public static readonly Color Cedar  = Hex(0xB98557); // fence, stakes, bins, greenhouse frame
        public static readonly Color Linen  = Hex(0xEFE6D2); // paint, trim, blooms, light
        public static readonly Color Poppy  = Hex(0xD8573C); // accent: shed door, ripe fruit, pavers

        // Derived tones. Each one mixes or shades the named colours above and adds no new hue.
        public static readonly Color FoliageDark  = Shade(Fir, 0.92f);
        public static readonly Color FoliageMid   = Color.Lerp(Fir, Meadow, 0.45f);
        public static readonly Color FoliageLight = Color.Lerp(Fir, Meadow, 0.8f);
        public static readonly Color Pine         = Shade(Color.Lerp(Fir, Zinc, 0.18f), 0.78f);
        public static readonly Color Bark         = Shade(Loam, 0.82f);
        public static readonly Color Mulch        = Color.Lerp(Loam, Cedar, 0.25f);
        public static readonly Color Soil         = Shade(Loam, 0.72f);
        public static readonly Color ShedPaint    = Color.Lerp(Fir, Meadow, 0.3f);
        public static readonly Color Roof         = Shade(Color.Lerp(Zinc, Loam, 0.35f), 0.5f);
        public static readonly Color Weathered    = Color.Lerp(Cedar, Zinc, 0.3f);
        public static readonly Color Terracotta   = Color.Lerp(Poppy, Loam, 0.35f);
        public static readonly Color Window       = Shade(Color.Lerp(Zinc, Fir, 0.3f), 0.35f);
        public static readonly Color Glass        = WithAlpha(Color.Lerp(Zinc, Linen, 0.4f), 0.28f);

        // Light and atmosphere.
        public static readonly Color SkyTint      = Color.Lerp(Zinc, Linen, 0.15f);
        public static readonly Color Horizon      = Color.Lerp(Zinc, Linen, 0.55f);
        public static readonly Color AmbientSky   = Color.Lerp(Zinc, Linen, 0.3f);
        public static readonly Color AmbientMid   = Shade(Color.Lerp(Meadow, Linen, 0.45f), 0.8f);
        public static readonly Color AmbientFloor = Shade(Loam, 0.55f);
        public static readonly Color SkyGround    = Shade(Meadow, 0.45f);

        /// <summary>Multiplies a texture without tinting it.</summary>
        public static readonly Color NoTint = new Color(1f, 1f, 1f, 1f);

        public static Color Shade(Color c, float k) => new Color(c.r * k, c.g * k, c.b * k, c.a);
        public static Color WithAlpha(Color c, float a) => new Color(c.r, c.g, c.b, a);

        static Color Hex(int rgb) => new Color(((rgb >> 16) & 0xFF) / 255f, ((rgb >> 8) & 0xFF) / 255f, (rgb & 0xFF) / 255f, 1f);
    }
}
