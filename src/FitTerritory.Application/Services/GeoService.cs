using FitTerritory.Application.Common;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using NetTopologySuite;
using NetTopologySuite.Geometries;

namespace FitTerritory.Application.Services;

public class GeoService : IGeoService
{
    // SRID 4326 = WGS84 (standard GPS lat/lng).
    private readonly GeometryFactory _factory =
        NtsGeometryServices.Instance.CreateGeometryFactory(srid: 4326);

    public LineString? BuildLineString(IReadOnlyList<ActivityPoint> points)
    {
        if (points.Count < 2) return null;
        // NetTopologySuite uses (X = longitude, Y = latitude).
        var coords = points
            .Select(p => new Coordinate(p.Longitude, p.Latitude))
            .ToArray();
        return _factory.CreateLineString(coords);
    }

    public double TotalDistanceMeters(IReadOnlyList<ActivityPoint> points, IReadOnlyList<int>? breaks = null)
    {
        double sum = 0;
        int next = 0; // breaks are in ascending order
        for (int i = 1; i < points.Count; i++)
        {
            if (next < (breaks?.Count ?? 0) && breaks![next] == i) { next++; continue; } // path unknown
            sum += Haversine(
                points[i - 1].Latitude, points[i - 1].Longitude,
                points[i].Latitude, points[i].Longitude);
        }
        return sum;
    }

    // Great-circle distance in meters.
    public double Haversine(double lat1, double lon1, double lat2, double lon2)
    {
        const double earthRadiusMeters = 6371000;
        double dLat = ToRadians(lat2 - lat1);        double dLon = ToRadians(lon2 - lon1);
        double a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                   Math.Cos(ToRadians(lat1)) * Math.Cos(ToRadians(lat2)) *
                   Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
        return earthRadiusMeters * 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
    }

    private static double ToRadians(double degrees) => degrees * Math.PI / 180.0;

    public Polygon? BuildTerritoryPolygon(IReadOnlyList<ActivityPoint> points)
    {
        if (points.Count < 3) return null;

        // Build the coordinate ring (X = longitude, Y = latitude).
        var coords = points
            .Select(p => new Coordinate(p.Longitude, p.Latitude))
            .ToList();

        // Ensure the ring is closed (first == last).
        if (!coords[0].Equals2D(coords[^1]))
            coords.Add(new Coordinate(coords[0].X, coords[0].Y));

        // Need at least 4 coordinates (3 distinct + closing point) for a ring.
        if (coords.Count < 4) return null;

        try
        {
            var ring = _factory.CreateLinearRing(coords.ToArray());
            var polygon = _factory.CreatePolygon(ring);

            if (polygon.IsValid)
                return Normalize(polygon);

            // Self-intersecting loop (figure-8, GPS jitter): Buffer(0) repairs it.
            var repaired = polygon.Buffer(0);
            return ExtractLargestPolygon(repaired);
        }
        catch
        {
            // Fallback: buffer the path into a thin corridor (~15m) and use its outline.
            var line = BuildLineString(points);
            if (line == null) return null;
            var buffered = line.Buffer(0.00013); // ~15m in degrees
            return ExtractLargestPolygon(buffered);
        }
    }

    // Approximate polygon area in square meters using a local equirectangular
    // projection centered on the polygon's centroid (accurate for small areas).
    // Distance (m) between the first and last GPS point — used to detect a closed loop.
    private const double LoopClosureMeters = 80.0;
    private const int MaxInteriorScanCells = 20000;

    /// <summary>
    /// Build a territory shaped exactly like the walked path (Strava-style),
    /// NOT snapped to a hex grid. The path is buffered into a corridor of the
    /// given radius so the base traces precisely where the user went; when the
    /// walk closes into a loop the enclosed interior is filled in too. Returns
    /// a single Polygon (SRID 4326), or null when there is too little data.
    /// Ground inside a GPS gap is not claimed; the largest connected area is kept.
    /// </summary>
    public Polygon? BuildTrackTerritory(
        IReadOnlyList<ActivityPoint> points, double corridorRadiusMeters, IReadOnlyList<int>? breaks = null) =>
        BuildTrackTerritories(points, corridorRadiusMeters, breaks).FirstOrDefault();

    public IReadOnlyList<Polygon> BuildTrackTerritories(
        IReadOnlyList<ActivityPoint> points, double corridorRadiusMeters, IReadOnlyList<int>? breaks = null) =>
        BuildTrackLand(points, corridorRadiusMeters, breaks).Areas;

    public TrackLand BuildTrackLand(IReadOnlyList<ActivityPoint> points, double corridorRadiusMeters,
        IReadOnlyList<int>? breaks = null, bool closeEnds = true)
    {
        if (points.Count == 0) return new TrackLand(Array.Empty<Polygon>(), Array.Empty<Polygon>());
        if (corridorRadiusMeters <= 0) corridorRadiusMeters = 15.0;

        // Convert the metric corridor radius to degrees (~111.32 km per degree).
        double radiusDeg = corridorRadiusMeters / 111320.0;

        var parts = new List<Geometry>();

        // 1) Corridor ribbon that follows the exact path, one per stretch.
        breaks ??= Array.Empty<int>();
        foreach (var stretch in RouteGaps.Split(points, breaks))
        {
            // A single point becomes a small circle.
            Geometry path = BuildLineString(stretch) is { } line
                ? line
                : _factory.CreatePoint(new Coordinate(stretch[0].Longitude, stretch[0].Latitude));
            var corridor = path.Buffer(radiusDeg);
            if (corridor is { IsEmpty: false }) parts.Add(corridor);
        }

        // 2) A walk that loops back does not have to meet its own start exactly. A thin line joins the
        // ends, and any short GPS dropout; a loop that was mostly not recorded is not joined.
        bool mostlyRecorded = breaks.Count == 0 ||
            TotalDistanceMeters(points, breaks) >= 0.9 * TotalDistanceMeters(points);
        if (closeEnds && points.Count >= 3 && mostlyRecorded && Haversine(
                points[0].Latitude, points[0].Longitude,
                points[^1].Latitude, points[^1].Longitude) <= LoopClosureMeters)
        {
            Join(points[^1], points[0]);
            foreach (int i in breaks)
                if (i > 0 && i < points.Count) Join(points[i - 1], points[i]);
        }

        // 3) Fill every space the ribbon encloses: one loop, a figure of 8, or a loop on the way.
        var loops = new List<Polygon>();
        var filled = new List<Geometry>();
        foreach (var ground in UnionParts(parts))
        {
            loops.AddRange(ground.InteriorRings.Select(hole => Normalize(_factory.CreatePolygon(hole.CoordinateSequence))));
            filled.Add(Normalize(_factory.CreatePolygon(ground.ExteriorRing.CoordinateSequence)));
        }
        return new TrackLand(UnionParts(filled), loops);

        void Join(ActivityPoint a, ActivityPoint b)
        {
            var link = _factory.CreateLineString(new[] { new Coordinate(a.Longitude, a.Latitude), new Coordinate(b.Longitude, b.Latitude) });
            if (link.Length > 0) parts.Add(link.Buffer(0.5 / 111320.0));
        }
    }

    /// <summary>
    /// Turn any walked path into a territory made of fixed hex-grid cells:
    /// every cell the path crosses becomes owned ground, and for a genuinely
    /// closed loop the cells enclosed inside are filled too. Open paths (A→B)
    /// and out-and-back walks therefore still claim a ribbon of cells. Returns
    /// the union of those cells as a single Polygon (SRID 4326), or null.
    /// </summary>
    public Polygon? BuildHexTerritory(
        IReadOnlyList<ActivityPoint> points, double hexRadiusMeters, bool fillInterior = true)
    {
        if (points.Count < 2 || hexRadiusMeters <= 0) return null;

        var path = points.Select(p => (p.Longitude, p.Latitude)).ToList();
        var cells = HexGrid.CellsAlongPath(path, hexRadiusMeters);

        // Fill interior cells only when the path really loops back on itself.
        double closureGap = Haversine(
            points[0].Latitude, points[0].Longitude,
            points[^1].Latitude, points[^1].Longitude);

        if (fillInterior && closureGap <= LoopClosureMeters)
        {
            var loop = BuildTerritoryPolygon(points);
            if (loop != null)
                AddInteriorCells(cells, loop, hexRadiusMeters);
        }

        if (cells.Count == 0) return null;

        var polys = cells
            .Select(c => (Geometry)_factory.CreatePolygon(
                _factory.CreateLinearRing(HexGrid.CellRing(c.q, c.r, hexRadiusMeters))))
            .ToArray();

        var union = _factory.BuildGeometry(polys).Union();
        return ExtractLargestPolygon(union);
    }

    // Add every hex cell whose center falls inside the loop polygon.
    private void AddInteriorCells(
        HashSet<(long q, long r)> cells, Polygon loop, double hexRadiusMeters)
    {
        var env = loop.EnvelopeInternal;
        var (q0, r0) = HexGrid.CellAt(env.MinX, env.MinY, hexRadiusMeters);
        var (q1, r1) = HexGrid.CellAt(env.MaxX, env.MaxY, hexRadiusMeters);
        var (q2, r2) = HexGrid.CellAt(env.MinX, env.MaxY, hexRadiusMeters);
        var (q3, r3) = HexGrid.CellAt(env.MaxX, env.MinY, hexRadiusMeters);

        long minQ = Math.Min(Math.Min(q0, q1), Math.Min(q2, q3)) - 1;
        long maxQ = Math.Max(Math.Max(q0, q1), Math.Max(q2, q3)) + 1;
        long minR = Math.Min(Math.Min(r0, r1), Math.Min(r2, r3)) - 1;
        long maxR = Math.Max(Math.Max(r0, r1), Math.Max(r2, r3)) + 1;

        if ((maxQ - minQ + 1) * (maxR - minR + 1) > MaxInteriorScanCells) return; // too large; skip fill

        var prepared = NetTopologySuite.Geometries.Prepared.PreparedGeometryFactory.Prepare(loop);
        for (long q = minQ; q <= maxQ; q++)
        for (long r = minR; r <= maxR; r++)
        {
            var (lng, lat) = HexGrid.CellCenter(q, r, hexRadiusMeters);
            if (prepared.Contains(_factory.CreatePoint(new Coordinate(lng, lat))))
                cells.Add((q, r));
        }
    }

    public double PolygonAreaSqMeters(Polygon polygon)
    {
        var centroid = polygon.Centroid;
        double lat0 = ToRadians(centroid.Y);
        double lon0 = ToRadians(centroid.X);

        double area = RingAreaSqMeters(polygon.ExteriorRing.Coordinates, lat0, lon0);
        for (int i = 0; i < polygon.NumInteriorRings; i++)
            area -= RingAreaSqMeters(polygon.GetInteriorRingN(i).Coordinates, lat0, lon0);

        return Math.Max(0, area);
    }

    // Shoelace area (m²) of a single ring using a local equirectangular projection.
    private static double RingAreaSqMeters(Coordinate[] ring, double lat0, double lon0)
    {
        const double R = 6371000;
        var projected = new Coordinate[ring.Length];
        for (int i = 0; i < ring.Length; i++)
        {
            double lat = ToRadians(ring[i].Y);
            double lon = ToRadians(ring[i].X);
            double x = R * (lon - lon0) * Math.Cos(lat0);
            double y = R * (lat - lat0);
            projected[i] = new Coordinate(x, y);
        }

        double area = 0;
        for (int i = 0; i < projected.Length - 1; i++)
            area += projected[i].X * projected[i + 1].Y - projected[i + 1].X * projected[i].Y;

        return Math.Abs(area) / 2.0;
    }

    // Largest single polygon of any geometry (SRID 4326), or null.
    public Polygon? LargestPolygon(Geometry geometry) => ExtractLargestPolygon(geometry);

    // a − b, returning the largest resulting polygon (repairs invalid geometry). Null if empty.
    public Polygon? SafeDifference(Geometry a, Geometry b)
    {
        return DifferenceParts(a, b).FirstOrDefault();
    }

    // Every polygon left after a − b, largest first (repairs invalid geometry).
    public IReadOnlyList<Polygon> DifferenceParts(Geometry a, Geometry b)
    {
        try { return Polygons(a.Difference(b)); }
        catch { return Polygons(a.Buffer(0).Difference(b.Buffer(0))); }
    }

    public IReadOnlyList<Polygon> SharedParts(Geometry a, Geometry b)
    {
        try { return Polygons(a.Intersection(b)); }
        catch { return Polygons(a.Buffer(0).Intersection(b.Buffer(0))); }
    }

    // Union of many geometries, returning the largest resulting polygon. Null if empty.
    public Polygon? SafeUnion(IEnumerable<Geometry> geometries) => UnionParts(geometries).FirstOrDefault();

    private IReadOnlyList<Polygon> UnionParts(IEnumerable<Geometry> geometries)
    {
        var arr = geometries.Where(g => g != null && !g.IsEmpty).ToArray();
        if (arr.Length == 0) return Array.Empty<Polygon>();
        if (arr.Length == 1) return Polygons(arr[0]);
        try { return Polygons(_factory.BuildGeometry(arr).Union()); }
        catch
        {
            var repaired = arr.Select(g => g.Buffer(0)).Cast<Geometry>().ToArray();
            return Polygons(_factory.BuildGeometry(repaired).Union());
        }
    }

    // Fraction (0..1) of the existing base covered by the challenger loop.
    public double OverlapFraction(Polygon challenger, Polygon existing)
    {
        double existingArea = PolygonAreaSqMeters(existing);
        if (existingArea <= 0) return 0;

        Geometry intersection;
        try
        {
            intersection = challenger.Intersection(existing);
        }
        catch
        {
            // Repair invalid geometries (self-intersections) and retry.
            intersection = challenger.Buffer(0).Intersection(existing.Buffer(0));
        }

        if (intersection.IsEmpty) return 0;

        double overlapArea = GeometryAreaSqMeters(intersection);
        return Math.Min(1.0, overlapArea / existingArea);
    }

    // Area of any polygonal geometry (Polygon or MultiPolygon) in square meters.
    private double GeometryAreaSqMeters(Geometry geometry)
    {
        switch (geometry)
        {
            case Polygon p when !p.IsEmpty:
                return PolygonAreaSqMeters(p);
            case MultiPolygon mp:
                double sum = 0;
                for (int i = 0; i < mp.NumGeometries; i++)
                    if (mp.GetGeometryN(i) is Polygon poly && !poly.IsEmpty)
                        sum += PolygonAreaSqMeters(poly);
                return sum;
            default:
                return 0;
        }
    }

    private Polygon? ExtractLargestPolygon(Geometry geometry)
    {
        return Polygons(geometry).FirstOrDefault();
    }

    // All non-empty polygons in any geometry (including mixed collections), largest first.
    private List<Polygon> Polygons(Geometry geometry) =>
        NetTopologySuite.Geometries.Utilities.PolygonExtracter.GetPolygons(geometry)
            .OfType<Polygon>()
            .Where(p => !p.IsEmpty)
            .OrderByDescending(p => p.Area)
            .Select(Normalize)
            .ToList();

    private Polygon Normalize(Polygon polygon)
    {
        polygon.SRID = 4326;
        return polygon;
    }
}

