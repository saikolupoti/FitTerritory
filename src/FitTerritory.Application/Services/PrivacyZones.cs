using System.Security.Cryptography;
using System.Text;
using FitTerritory.Application.Common;
using FitTerritory.Application.Interfaces;
using Microsoft.Extensions.Options;
using NetTopologySuite;
using NetTopologySuite.Geometries;
using NetTopologySuite.Geometries.Utilities;

namespace FitTerritory.Application.Services;

/// <summary>
/// Areas around the places where someone starts and stops, usually their home. They are
/// cut out of bases, because every signed-in user can see bases.
/// </summary>
public class PrivacyZones
{
    private const double MetersPerDegree = 111_320;
    private readonly GeometryFactory _factory =
        NtsGeometryServices.Instance.CreateGeometryFactory(srid: 4326);
    private readonly IGeoService _geo;
    private readonly double _radius;
    private readonly byte[] _key;

    public PrivacyZones(IGeoService geo, IOptions<TerritorySettings> cfg, IOptions<JwtSettings> jwt)
    {
        _geo = geo;
        _radius = cfg.Value.HiddenRadiusMeters;
        // A key of its own, so nothing here says anything about the signing key.
        _key = HMACSHA256.HashData(Encoding.UTF8.GetBytes(jwt.Value.Secret), "privacy-zones"u8);
    }

    // Zones for one route; coordinates are longitude, latitude.
    public IReadOnlyList<Geometry> Around(
        Guid userId, IReadOnlyList<Coordinate> route, IReadOnlyList<int>? breaks = null)
    {
        if (_radius <= 0 || route.Count == 0) return Array.Empty<Geometry>();

        var ends = new List<Coordinate> { route[0], route[^1] };
        // After a long unrecorded stretch, such as a drive, both sides are a stop and a start.
        foreach (int i in breaks ?? Array.Empty<int>())
            if (i > 0 && i < route.Count &&
                _geo.Haversine(route[i - 1].Y, route[i - 1].X, route[i].Y, route[i].X) > 2 * _radius)
                ends.AddRange(new[] { route[i - 1], route[i] });

        return ends.Select(end => Zone(userId, end)).ToList();
    }

    // What is left of an area outside the zones, largest first.
    public IReadOnlyList<Polygon> Cut(Polygon area, IReadOnlyList<Geometry> zones)
    {
        IReadOnlyList<Polygon> parts = new[] { area };
        foreach (var zone in zones)
            parts = parts
                .SelectMany(p => p.Intersects(zone) ? _geo.DifferenceParts(p, zone) : new[] { p })
                .ToList();
        return parts.OrderByDescending(p => p.Area).ToList();
    }

    private Geometry Zone(Guid userId, Coordinate end)
    {
        // The middle of the missing circle would give the exact place away, so shift it. The
        // shift must stay the same for a person in a place: random ones average out over many walks.
        var place = FormattableString.Invariant($"{userId:N}:{Math.Floor(end.Y * 100)}:{Math.Floor(end.X * 100)}");
        var hash = HMACSHA256.HashData(_key, Encoding.UTF8.GetBytes(place));
        double angle = BitConverter.ToUInt32(hash, 0) / (double)uint.MaxValue * 2 * Math.PI;
        double shift = _radius * (0.2 + 0.2 * BitConverter.ToUInt32(hash, 4) / uint.MaxValue);

        double perLng = MetersPerDegree * Math.Max(0.01, Math.Cos(end.Y * Math.PI / 180));
        var circle = _factory.CreatePoint(new Coordinate(0, 0)).Buffer(_radius, 16);
        return new AffineTransformation()
            .Translate(shift * Math.Cos(angle), shift * Math.Sin(angle))
            .Scale(1 / perLng, 1 / MetersPerDegree)
            .Translate(end.X, end.Y)
            .Transform(circle);
    }
}
