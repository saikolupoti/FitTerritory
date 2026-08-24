using NetTopologySuite.Geometries;

namespace FitTerritory.Application.Common;

/// <summary>
/// A fixed, global flat-top hexagonal grid used to turn any walked path into a
/// set of ownable map cells. The grid is deterministic: the same lat/lng always
/// maps to the same cell for every user, which is what makes "walk the same
/// cells to capture" work.
///
/// Coordinates are projected to planar meters with a fixed linear transform
/// (accurate for a single metro area; distortion grows far from the reference
/// latitude but the grid stays globally consistent).
/// </summary>
public static class HexGrid
{
    // Reference latitude for the metric projection (Hyderabad ~17.385).
    private const double RefLatDeg = 17.385;
    private static readonly double MetersPerDegLng = 111_320.0 * Math.Cos(RefLatDeg * Math.PI / 180.0);
    private const double MetersPerDegLat = 110_540.0;
    private static readonly double Sqrt3 = Math.Sqrt(3.0);

    private static (double x, double y) Project(double lng, double lat)
        => (lng * MetersPerDegLng, lat * MetersPerDegLat);

    private static (double lng, double lat) Unproject(double x, double y)
        => (x / MetersPerDegLng, y / MetersPerDegLat);

    /// <summary>Axial cell (q, r) that contains the given lng/lat, for hex circumradius R (meters).</summary>
    public static (long q, long r) CellAt(double lng, double lat, double radiusMeters)
    {
        var (x, y) = Project(lng, lat);
        double qf = (2.0 / 3.0 * x) / radiusMeters;
        double rf = (-1.0 / 3.0 * x + Sqrt3 / 3.0 * y) / radiusMeters;
        return CubeRound(qf, rf);
    }

    /// <summary>Center of a cell in lng/lat.</summary>
    public static (double lng, double lat) CellCenter(long q, long r, double radiusMeters)
    {
        double x = radiusMeters * (1.5 * q);
        double y = radiusMeters * (Sqrt3 * (r + q / 2.0));
        return Unproject(x, y);
    }

    /// <summary>Closed 7-point ring (lng/lat) outlining a hex cell, for building a polygon.</summary>
    public static Coordinate[] CellRing(long q, long r, double radiusMeters)
    {
        double cx = radiusMeters * (1.5 * q);
        double cy = radiusMeters * (Sqrt3 * (r + q / 2.0));
        var ring = new Coordinate[7];
        for (int i = 0; i < 6; i++)
        {
            double ang = Math.PI / 180.0 * (60.0 * i); // flat-top corners at 0,60,...,300
            double px = cx + radiusMeters * Math.Cos(ang);
            double py = cy + radiusMeters * Math.Sin(ang);
            var (lng, lat) = Unproject(px, py);
            ring[i] = new Coordinate(lng, lat);
        }
        ring[6] = ring[0].Copy(); // close the ring
        return ring;
    }

    /// <summary>
    /// All cells the path passes through. The path is densely sampled (finer than
    /// the cell size) so no crossed cell is missed.
    /// </summary>
    public static HashSet<(long q, long r)> CellsAlongPath(
        IReadOnlyList<(double lng, double lat)> path, double radiusMeters)
    {
        var set = new HashSet<(long, long)>();
        if (path.Count == 0) return set;

        set.Add(CellAt(path[0].lng, path[0].lat, radiusMeters));
        double step = radiusMeters * 0.5; // sample spacing in meters

        for (int i = 1; i < path.Count; i++)
        {
            var (ax, ay) = Project(path[i - 1].lng, path[i - 1].lat);
            var (bx, by) = Project(path[i].lng, path[i].lat);
            double dx = bx - ax, dy = by - ay;
            double segLen = Math.Sqrt(dx * dx + dy * dy);
            int steps = Math.Max(1, (int)Math.Ceiling(segLen / step));
            for (int s = 1; s <= steps; s++)
            {
                double t = (double)s / steps;
                var (lng, lat) = Unproject(ax + dx * t, ay + dy * t);
                set.Add(CellAt(lng, lat, radiusMeters));
            }
        }
        return set;
    }

    private static (long q, long r) CubeRound(double qf, double rf)
    {
        double xc = qf;
        double zc = rf;
        double yc = -xc - zc;

        double rx = Math.Round(xc);
        double ry = Math.Round(yc);
        double rz = Math.Round(zc);

        double dx = Math.Abs(rx - xc);
        double dy = Math.Abs(ry - yc);
        double dz = Math.Abs(rz - zc);

        if (dx > dy && dx > dz) rx = -ry - rz;
        else if (dy > dz) ry = -rx - rz;
        else rz = -rx - ry;

        return ((long)rx, (long)rz);
    }
}
