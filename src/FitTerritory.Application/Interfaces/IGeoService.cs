using FitTerritory.Domain.Entities;
using NetTopologySuite.Geometries;

namespace FitTerritory.Application.Interfaces;

// Ground a walk covers, and the loops (the space inside the walked ribbon) that were filled in it.
public record TrackLand(IReadOnlyList<Polygon> Areas, IReadOnlyList<Polygon> Loops);

public interface IGeoService
{
    LineString? BuildLineString(IReadOnlyList<ActivityPoint> points);
    // Distance along the route, leaving out GPS gaps (see RouteGaps).
    double TotalDistanceMeters(IReadOnlyList<ActivityPoint> points, IReadOnlyList<int>? breaks = null);
    double Haversine(double lat1, double lon1, double lat2, double lon2);

    // Convert a closed GPS loop into a valid polygon (SRID 4326), or null if it
    // cannot form a usable area.
    Polygon? BuildTerritoryPolygon(IReadOnlyList<ActivityPoint> points);

    // Build a territory shaped exactly like the walked path (corridor ribbon +
    // filled interior for closed loops), unioned into a single Polygon (4326).
    Polygon? BuildTrackTerritory(
        IReadOnlyList<ActivityPoint> points, double corridorRadiusMeters, IReadOnlyList<int>? breaks = null);

    // The same, but every separate area a route with GPS gaps leaves, largest first.
    IReadOnlyList<Polygon> BuildTrackTerritories(
        IReadOnlyList<ActivityPoint> points, double corridorRadiusMeters, IReadOnlyList<int>? breaks = null);

    // The same with its loops. Every loop along the way is filled, not only one that ends at the start.
    // `closeEnds`: also join a finish near the start, and short gaps on the way.
    TrackLand BuildTrackLand(IReadOnlyList<ActivityPoint> points, double corridorRadiusMeters,
        IReadOnlyList<int>? breaks = null, bool closeEnds = true);

    // Turn any walked path (open, out-and-back or loop) into a territory built
    // from fixed hex-grid cells, unioned into a single Polygon (SRID 4326).
    Polygon? BuildHexTerritory(
        IReadOnlyList<ActivityPoint> points, double hexRadiusMeters, bool fillInterior = true);

    // Approximate area of a lat/lng polygon in square meters.
    double PolygonAreaSqMeters(Polygon polygon);

    // Fraction (0..1) of the existing base that the challenger loop covers,
    // i.e. area(challenger ∩ existing) / area(existing). Used for capture rules.
    double OverlapFraction(Polygon challenger, Polygon existing);

    // Largest single polygon of any geometry, or null if none.
    Polygon? LargestPolygon(Geometry geometry);

    // a − b as the largest resulting polygon (repairs invalid input); null if empty.
    Polygon? SafeDifference(Geometry a, Geometry b);

    // Every polygon left after a − b, largest first; empty when b covers a.
    IReadOnlyList<Polygon> DifferenceParts(Geometry a, Geometry b);

    // Every polygon that a and b share, largest first.
    IReadOnlyList<Polygon> SharedParts(Geometry a, Geometry b);

    // Union of many geometries as the largest resulting polygon; null if empty.
    Polygon? SafeUnion(IEnumerable<Geometry> geometries);
}

