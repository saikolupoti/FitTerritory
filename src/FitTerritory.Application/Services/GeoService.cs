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
}
