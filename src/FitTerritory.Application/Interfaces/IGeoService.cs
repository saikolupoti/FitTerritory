using FitTerritory.Domain.Entities;

namespace FitTerritory.Application.Interfaces;

public interface IGeoService
{
    NetTopologySuite.Geometries.LineString? BuildLineString(IReadOnlyList<ActivityPoint> points);
    double TotalDistanceMeters(IReadOnlyList<ActivityPoint> points);
    double Haversine(double lat1, double lon1, double lat2, double lon2);
}
