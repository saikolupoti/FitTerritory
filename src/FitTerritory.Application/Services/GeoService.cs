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

    public double TotalDistanceMeters(IReadOnlyList<ActivityPoint> points)
    {
        double sum = 0;
        for (int i = 1; i < points.Count; i++)
        {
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
        double dLat = ToRadians(lat2 - lat1);
        double dLon = ToRadians(lon2 - lon1);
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
    public double PolygonAreaSqMeters(Polygon polygon)
    {
        var centroid = polygon.Centroid;
        double lat0 = ToRadians(centroid.Y);
        double lon0 = ToRadians(centroid.X);
        const double R = 6371000;

        var ring = polygon.ExteriorRing.Coordinates;
        var projected = new Coordinate[ring.Length];
        for (int i = 0; i < ring.Length; i++)
        {
            double lat = ToRadians(ring[i].Y);
            double lon = ToRadians(ring[i].X);
            double x = R * (lon - lon0) * Math.Cos(lat0);
            double y = R * (lat - lat0);
            projected[i] = new Coordinate(x, y);
        }

        // Shoelace formula.
        double area = 0;
        for (int i = 0; i < projected.Length - 1; i++)
            area += projected[i].X * projected[i + 1].Y - projected[i + 1].X * projected[i].Y;

        return Math.Abs(area) / 2.0;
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
        return geometry switch
        {
            Polygon p when !p.IsEmpty => Normalize(p),
            MultiPolygon mp when mp.NumGeometries > 0 =>
                Normalize((Polygon)Enumerable.Range(0, mp.NumGeometries)
                    .Select(i => mp.GetGeometryN(i))
                    .OrderByDescending(g => g.Area)
                    .First()),
            _ => null
        };
    }

    private Polygon Normalize(Polygon polygon)
    {
        polygon.SRID = 4326;
        return polygon;
    }
}

