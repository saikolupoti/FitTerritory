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
    private readonly INotificationService _notifications;
    private readonly TerritorySettings _cfg;
    private readonly GeometryFactory _factory =
        NtsGeometryServices.Instance.CreateGeometryFactory(srid: 4326);

    public TerritoryService(
        IAppDbContext db,
        IGeoService geo,
        INotificationService notifications,
        IOptions<TerritorySettings> cfg)
    {
        _db = db;
        _geo = geo;
        _notifications = notifications;
        _cfg = cfg.Value;
    }

    public async Task<TerritoryResult?> ProcessLoopAsync(
        Activity activity, IReadOnlyList<ActivityPoint> points)
    {
        var polygon = _geo.BuildTerritoryPolygon(points);
        if (polygon == null) return null;

        double areaSqM = _geo.PolygonAreaSqMeters(polygon);
        if (areaSqM < _cfg.MinAreaSqMeters) return null; // too small to be a base

        var challenger = await _db.Users
            .Where(u => u.Id == activity.UserId)
            .Select(u => new { u.City, u.Username })
            .FirstOrDefaultAsync();
        var now = DateTime.UtcNow;

        // Find existing bases whose area intersects this loop (ST_Intersects via GiST).
        var candidates = await _db.Territories
            .Where(t => t.Polygon.Intersects(polygon))
            .Include(t => t.Owner)
            .ToListAsync();

        // Measure how much of each existing base this loop covers.
        var scored = candidates
            .Select(t => new { Territory = t, Overlap = _geo.OverlapFraction(polygon, t.Polygon) })
            .ToList();

        // 1) Capture: a rival's base we cover enough and that isn't on cooldown.
        var captureTarget = scored
            .Where(s => s.Territory.OwnerUserId != activity.UserId
                        && s.Overlap >= _cfg.CaptureOverlapThreshold
                        && (s.Territory.CooldownUntil == null || s.Territory.CooldownUntil <= now))
            .OrderByDescending(s => s.Overlap)
            .FirstOrDefault();

        if (captureTarget != null)
            return await CaptureAsync(captureTarget.Territory, captureTarget.Overlap,
                activity, polygon, areaSqM, challenger?.Username, now);

        // 2) Defend: our own base we re-ran enough to refresh (not a new base).
        var defendTarget = scored
            .Where(s => s.Territory.OwnerUserId == activity.UserId
                        && s.Overlap >= _cfg.DefendOverlapThreshold)
            .OrderByDescending(s => s.Overlap)
            .FirstOrDefault();

        if (defendTarget != null)
            return Defend(defendTarget.Territory, defendTarget.Overlap,
                activity, polygon, areaSqM, now);

        // 3) Create: fresh ground → a brand-new base owned by the runner.
        return await CreateAsync(activity, polygon, areaSqM, challenger?.City, now);
    }

    private async Task<TerritoryResult> CreateAsync(
        Activity activity, Polygon polygon, double areaSqM, string? city, DateTime now)
    {
        var name = await GenerateNameAsync(activity.UserId);

        var territory = new Territory
        {
            Id = Guid.NewGuid(),
            OwnerUserId = activity.UserId,
            SourceActivityId = activity.Id,
            Name = name,
            Polygon = polygon,
            AreaSqM = areaSqM,
            City = city,
            DistanceBand = Band(activity.DistanceMeters),
            CapturedAt = now,
            CooldownUntil = now.AddHours(_cfg.CooldownHours),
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
            CapturedAt = now
        });

        return new TerritoryResult(
            "Created", territory.Id, territory.Name, areaSqM,
            _cfg.NewBaseBonus, 0, null);
    }

    private async Task<TerritoryResult> CaptureAsync(
        Territory target, double overlap, Activity activity,
        Polygon polygon, double areaSqM, string? challengerName, DateTime now)
    {
        var previousOwnerId = target.OwnerUserId;
        var previousOwnerName = target.Owner?.Username;

        // Transfer ownership; the base re-forms around the challenger's loop.
        target.OwnerUserId = activity.UserId;
        target.SourceActivityId = activity.Id;
        target.Polygon = polygon;
        target.AreaSqM = areaSqM;
        target.DistanceBand = Band(activity.DistanceMeters);
        target.CapturedAt = now;
        target.CooldownUntil = now.AddHours(_cfg.CooldownHours);
        target.EnergyPoints += _cfg.EnergyPerCapture;
        target.CaptureCount += 1;
        target.Version += 1; // optimistic-concurrency token guards against races

        _db.Captures.Add(new Capture
        {
            Id = Guid.NewGuid(),
            TerritoryId = target.Id,
            PreviousOwnerId = previousOwnerId,
            NewOwnerId = activity.UserId,
            ActivityId = activity.Id,
            OverlapPercentage = Math.Round(overlap * 100, 1),
            Action = "Captured",
            CapturedAt = now
        });

        // Tell the previous owner their base was taken.
        await _notifications.NotifyAsync(
            previousOwnerId,
            "BaseCaptured",
            "Base captured!",
            $"{challengerName ?? "A rival"} captured your base \"{target.Name}\".",
            target.Id);

        return new TerritoryResult(
            "Captured", target.Id, target.Name, areaSqM,
            _cfg.CaptureBonus, Math.Round(overlap * 100, 1), previousOwnerName);
    }

    private TerritoryResult Defend(
        Territory target, double overlap, Activity activity,
        Polygon polygon, double areaSqM, DateTime now)
    {
        // Refresh the base with the new loop and extend its protection.
        target.SourceActivityId = activity.Id;
        target.Polygon = polygon;
        target.AreaSqM = areaSqM;
        target.DistanceBand = Band(activity.DistanceMeters);
        target.CapturedAt = now;
        target.CooldownUntil = now.AddHours(_cfg.CooldownHours);
        target.EnergyPoints += _cfg.EnergyPerCapture;
        target.Version += 1;

        _db.Captures.Add(new Capture
        {
            Id = Guid.NewGuid(),
            TerritoryId = target.Id,
            PreviousOwnerId = activity.UserId,
            NewOwnerId = activity.UserId,
            ActivityId = activity.Id,
            OverlapPercentage = Math.Round(overlap * 100, 1),
            Action = "Defended",
            CapturedAt = now
        });

        return new TerritoryResult(
            "Defended", target.Id, target.Name, areaSqM,
            _cfg.DefendBonus, Math.Round(overlap * 100, 1), null);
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

    public async Task<IReadOnlyList<CaptureHistoryItem>> GetHistoryAsync(Guid territoryId)
    {
        var caps = await _db.Captures
            .Where(c => c.TerritoryId == territoryId)
            .OrderByDescending(c => c.CapturedAt)
            .ToListAsync();

        if (caps.Count == 0) return new List<CaptureHistoryItem>();

        var userIds = caps.Select(c => c.NewOwnerId)
            .Concat(caps.Where(c => c.PreviousOwnerId != null).Select(c => c.PreviousOwnerId!.Value))
            .Distinct()
            .ToList();

        var names = await _db.Users
            .Where(u => userIds.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.Username);

        return caps.Select(c => new CaptureHistoryItem(
            c.Id,
            c.Action,
            c.PreviousOwnerId is { } pid && names.TryGetValue(pid, out var pn) ? pn : null,
            names.TryGetValue(c.NewOwnerId, out var nn) ? nn : "Unknown",
            c.OverlapPercentage,
            c.CapturedAt)).ToList();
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
