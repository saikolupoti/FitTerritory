using FitTerritory.Domain.Entities;
using NetTopologySuite.Geometries;

namespace FitTerritory.Application.Interfaces;

public interface IGeoService
{
    LineString? BuildLineString(IReadOnlyList<ActivityPoint> points);
    double TotalDistanceMeters(IReadOnlyList<ActivityPoint> points);
    double Haversine(double lat1, double lon1, double lat2, double lon2);

    // Convert a closed GPS loop into a valid polygon (SRID 4326), or null if it
    // cannot form a usable area.
    Polygon? BuildTerritoryPolygon(IReadOnlyList<ActivityPoint> points);

    // Approximate area of a lat/lng polygon in square meters.
    double PolygonAreaSqMeters(Polygon polygon);

    // Fraction (0..1) of the existing base that the challenger loop covers,
    // i.e. area(challenger ∩ existing) / area(existing). Used for capture rules.
    double OverlapFraction(Polygon challenger, Polygon existing);
}

