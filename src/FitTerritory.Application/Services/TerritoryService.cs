using FitTerritory.Application.Common;
using FitTerritory.Application.Dtos.Territories;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using NetTopologySuite;
using NetTopologySuite.Geometries;

namespace FitTerritory.Application.Services;

public class TerritoryService : ITerritoryService
{
    private readonly IAppDbContext _db;
    private readonly IGeoService _geo;
    private readonly TerritorySettings _cfg;
    private readonly GeometryFactory _factory =
        NtsGeometryServices.Instance.CreateGeometryFactory(srid: 4326);

    public TerritoryService(IAppDbContext db, IGeoService geo, IOptions<TerritorySettings> cfg)
    {
        _db = db;
        _geo = geo;
        _cfg = cfg.Value;
    }

    public async Task<TerritoryResult?> ProcessLoopAsync(
        Activity activity, IReadOnlyList<ActivityPoint> points)
    {
        var polygon = _geo.BuildTerritoryPolygon(points);
        if (polygon == null) return null;

        double areaSqM = _geo.PolygonAreaSqMeters(polygon);
        if (areaSqM < _cfg.MinAreaSqMeters) return null; // too small to be a base

        // Phase 2: every valid loop creates a new base owned by the runner.
        // (Phase 3 will add overlap-based capture of existing bases.)
        var name = await GenerateNameAsync(activity.UserId);

        // Inherit the owner's profile city (free; no reverse-geocoding needed).
        var ownerCity = await _db.Users
            .Where(u => u.Id == activity.UserId)
            .Select(u => u.City)
            .FirstOrDefaultAsync();

        var territory = new Territory
        {
            Id = Guid.NewGuid(),
            OwnerUserId = activity.UserId,
            SourceActivityId = activity.Id,
            Name = name,
            Polygon = polygon,
            AreaSqM = areaSqM,
            City = ownerCity,
            DistanceBand = Band(activity.DistanceMeters),
            CapturedAt = DateTime.UtcNow,
            CooldownUntil = DateTime.UtcNow.AddHours(_cfg.CooldownHours),
            EnergyPoints = _cfg.StartingEnergy,
            CaptureCount = 0,
            Version = 1
        };
        _db.Territories.Add(territory);

        _db.Captures.Add(new Capture
        {
            Id = Guid.NewGuid(),
            TerritoryId = territory.Id,
            PreviousOwnerId = null,
            NewOwnerId = activity.UserId,
            ActivityId = activity.Id,
            OverlapPercentage = 0,
            Action = "Created",
            CapturedAt = DateTime.UtcNow
        });

        return new TerritoryResult(
            "Created", territory.Id, territory.Name, areaSqM,
            _cfg.NewBaseBonus, 0, null);
    }

    public async Task<IReadOnlyList<TerritorySummary>> GetMineAsync(Guid userId)
    {
        var list = await _db.Territories
            .Where(t => t.OwnerUserId == userId)
            .Include(t => t.Owner)
            .OrderByDescending(t => t.CapturedAt)
            .ToListAsync();
        return list.Select(ToSummary).ToList();
    }

    public async Task<IReadOnlyList<TerritorySummary>> GetNearbyAsync(
        double lat, double lng, double radiusMeters)
    {
        var center = _factory.CreatePoint(new Coordinate(lng, lat));
        // Convert meters to approximate degrees for the bounding filter.
        double radiusDegrees = radiusMeters / 111_320.0;

        var list = await _db.Territories
            .Where(t => t.Polygon.Distance(center) <= radiusDegrees)
            .Include(t => t.Owner)
            .OrderBy(t => t.Polygon.Distance(center))
            .Take(100)
            .ToListAsync();
        return list.Select(ToSummary).ToList();
    }

    public async Task<TerritorySummary?> GetByIdAsync(Guid id)
    {
        var t = await _db.Territories
            .Include(x => x.Owner)
            .FirstOrDefaultAsync(x => x.Id == id);
        return t == null ? null : ToSummary(t);
    }

    private TerritorySummary ToSummary(Territory t)
    {
        var c = t.Polygon.Centroid;
        return new TerritorySummary(
            t.Id, t.Name, t.OwnerUserId, t.Owner?.Username,
            Math.Round(t.AreaSqM, 1), t.DistanceBand, t.City,
            c.Y, c.X, t.CapturedAt, t.CaptureCount);
    }

    private async Task<string> GenerateNameAsync(Guid userId)
    {
        var count = await _db.Territories.CountAsync(t => t.OwnerUserId == userId);
        return $"Base #{count + 1}";
    }

    private static string Band(double distanceMeters) => distanceMeters switch
    {
        < 2000 => "0.5-2",
        < 5000 => "2-5",
        _ => "5+"
    };
}
