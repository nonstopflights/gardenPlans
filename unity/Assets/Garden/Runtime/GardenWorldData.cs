using System;

namespace Garden
{
    /// <summary>Shape of Data/garden_world.json (written by prep_unity.py). All positions are in scene coordinates.</summary>
    [Serializable]
    public class GardenWorldData
    {
        public double latitude, longitude;
        public float uBearing;
        public Bed[] beds;
        public Terrain terrain;
        public float casterSize;
        /// <summary>Shadow-only boxes for the shed and back border: x, ground y, z, height — four floats each.</summary>
        public float[] casters;
        public float[] spawn, spawnLookAt, center;
        public ShedTree shedTree;

        [Serializable] public class Bed { public string id; public float[] pos; public float w, l; public bool round; }
        [Serializable] public class Terrain { public int width, height; public float[] vertices; public Part[] parts; }
        [Serializable] public class Part { public int cls; public string color; public int[] triangles; }
        [Serializable] public class ShedTree { public float[] crown, crownScale, trunk; public float trunkHeight; }
    }
}
