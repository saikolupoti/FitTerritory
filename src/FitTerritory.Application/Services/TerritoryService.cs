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
    private readonly IReverseGeocoder _geocoder;
    private readonly TerritorySettings _cfg;
    private readonly GeometryFactory _factory =
        NtsGeometryServices.Instance.CreateGeometryFactory(srid: 4326);

    public TerritoryService(
        IAppDbContext db,
        IGeoService geo,
        INotificationService notifications,
        IReverseGeocoder geocoder,
        IOptions<TerritorySettings> cfg)
    {
        _db = db;
        _geo = geo;
        _notifications = notifications;
        _geocoder = geocoder;
        _cfg = cfg.Value;
    }

    public async Task<TerritoryResult?> ProcessLoopAsync(
        Activity activity, IReadOnlyList<ActivityPoint> points)
    {
        // Join the completion transaction, including any nested SaveChanges.
        // The shared lock also covers claims with no pre-existing overlapping row.
        await _db.LockTerritoryClaimsAsync();

        // The exact walked-track shape (corridor ribbon + interior fill for loops).
        var claimPoly = _geo.BuildTrackTerritory(points, _cfg.CorridorRadiusMeters);
        if (claimPoly == null) return null;

        var challenger = await _db.Users
            .Where(u => u.Id == activity.UserId)
            .Select(u => new { u.City, u.Username })
            .FirstOrDefaultAsync();
        var now = DateTime.UtcNow;

        var candidates = await _db.Territories
            .Where(t => t.Polygon.Intersects(claimPoly))
            .Include(t => t.Owner)
            .ToListAsync();

        // Ground the challenger will end up owning (starts as the walked cells).
        Geometry claim = claimPoly;

        var selfBases = new List<Territory>();
        var fullyCaptured = new List<Territory>();
        var partiallyCaptured = new List<Territory>();
        var shared = new List<Territory>();

        foreach (var t in candidates)
        {
            if (t.OwnerUserId == activity.UserId) { selfBases.Add(t); continue; }

            // Co-ownership: the rival's base was claimed moments ago (both out walking
            // at the same time) → share the ground instead of capturing it.
            if ((now - t.CapturedAt).TotalSeconds <= _cfg.SharedWindowSeconds)
            {
                shared.Add(t);
                continue; // t stays intact AND the challenger keeps the overlapping cells
            }

            // Cooldown-protected → cannot take; yield those cells back to the owner.
            if (t.CooldownUntil != null && t.CooldownUntil > now)
            {
                claim = _geo.SafeDifference(claim, t.Polygon) ?? claim;
                continue;
            }

            // Take only the portion the challenger actually walked over.
            var remaining = _geo.SafeDifference(t.Polygon, claimPoly);
            double remainArea = remaining == null ? 0 : _geo.PolygonAreaSqMeters(remaining);
            double taken = Math.Max(0, t.AreaSqM - remainArea);

            if (taken < _cfg.MinTransferAreaSqM)
            {
                // Barely grazed it → leave the rival's base alone, yield the few cells.
                claim = _geo.SafeDifference(claim, t.Polygon) ?? claim;
                continue;
            }

            if (remaining == null || remainArea < _cfg.MinRemainAreaSqM)
            {
                fullyCaptured.Add(t); // whole base taken
            }
            else
            {
                t.Polygon = remaining;
                t.AreaSqM = remainArea;
                t.Version += 1;
                partiallyCaptured.Add(t);
            }
        }

        // Merge the challenger's own overlapping bases + fully-captured rivals into one.
        var mergeParts = new List<Geometry> { claim };
        mergeParts.AddRange(selfBases.Select(s => (Geometry)s.Polygon));
        mergeParts.AddRange(fullyCaptured.Select(f => (Geometry)f.Polygon));
        var finalPoly = _geo.SafeUnion(mergeParts) ?? claimPoly;
        double finalArea = _geo.PolygonAreaSqMeters(finalPoly);

        // City comes from where the base actually is, not the user's registration.
        string? city = await ResolveCityAsync(finalPoly, challenger?.City);

        bool captured = fullyCaptured.Count > 0 || partiallyCaptured.Count > 0;

        // Pick the surviving row: reuse the challenger's largest existing base if any.
        Territory survivor;
        string action;
        int bonus;

        var primarySelf = selfBases.OrderByDescending(s => s.AreaSqM).FirstOrDefault();
        if (primarySelf != null)
        {
            survivor = primarySelf;
            foreach (var extra in selfBases.Where(s => s.Id != primarySelf.Id))
                _db.Territories.Remove(extra);
            action = captured ? "Captured" : "Defended";
            bonus = captured ? _cfg.CaptureBonus : _cfg.DefendBonus;
        }
        else
        {
            survivor = new Territory
            {
                Id = Guid.NewGuid(),
                OwnerUserId = activity.UserId,
                Name = await GenerateNameAsync(activity.UserId),
                CaptureCount = 0,
                Version = 1,
                EnergyPoints = _cfg.StartingEnergy,
            };
            _db.Territories.Add(survivor);
            action = captured ? "Captured" : shared.Count > 0 ? "Shared" : "Created";
            bonus = captured ? _cfg.CaptureBonus : _cfg.NewBaseBonus;
        }

        foreach (var f in fullyCaptured) _db.Territories.Remove(f);

        survivor.SourceActivityId = activity.Id;
        survivor.Polygon = finalPoly;
        survivor.AreaSqM = finalArea;
        survivor.City = city;
        survivor.DistanceBand = Band(activity.DistanceMeters);
        survivor.CapturedAt = now;
        survivor.CooldownUntil = now.AddHours(_cfg.CooldownHours);
        if (captured || action == "Defended") survivor.EnergyPoints += _cfg.EnergyPerCapture;
        if (captured) survivor.CaptureCount += 1;
        survivor.Version += 1;

        // Reflect the challenger's current location on their profile/leaderboard city.
        if (city != null)
        {
            var me = await _db.Users.FindAsync(activity.UserId);
            if (me != null) me.City = city;
        }

        _db.Captures.Add(new Capture
        {
            Id = Guid.NewGuid(),
            TerritoryId = survivor.Id,
            PreviousOwnerId = null,
            NewOwnerId = activity.UserId,
            ActivityId = activity.Id,
            OverlapPercentage = 0,
            Action = action,
            CapturedAt = now
        });

        foreach (var f in fullyCaptured)
            await _notifications.NotifyAsync(f.OwnerUserId, "BaseCaptured", "Base captured!",
                $"{challenger?.Username ?? "A rival"} captured your base \"{f.Name}\".", survivor.Id);
        foreach (var t in partiallyCaptured)
            await _notifications.NotifyAsync(t.OwnerUserId, "BasePartiallyCaptured",
                "Part of your base was taken",
                $"{challenger?.Username ?? "A rival"} captured part of your base \"{t.Name}\".", t.Id);
        foreach (var s in shared)
            await _notifications.NotifyAsync(s.OwnerUserId, "BaseShared", "Base shared!",
                $"You now share an area with {challenger?.Username ?? "a rival"}.", s.Id);

        string? prevOwnerName = fullyCaptured.FirstOrDefault()?.Owner?.Username
                                ?? partiallyCaptured.FirstOrDefault()?.Owner?.Username;

        return new TerritoryResult(action, survivor.Id, survivor.Name, finalArea, bonus, 0, prevOwnerName);
    }

    private async Task<string?> ResolveCityAsync(Polygon poly, string? fallback)
    {
        try
        {
            var c = poly.Centroid;
            var city = await _geocoder.CityAsync(c.Y, c.X);
            return string.IsNullOrWhiteSpace(city) ? fallback : city;
        }
        catch { return fallback; }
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
        var boundary = t.Polygon.ExteriorRing.Coordinates
            .Select(coord => new[] { coord.X, coord.Y }) // [lng, lat]
            .ToList();
        return new TerritorySummary(
            t.Id, t.Name, t.OwnerUserId, t.Owner?.Username,
            Math.Round(t.AreaSqM, 1), t.DistanceBand, t.City,
            c.Y, c.X, t.CapturedAt, t.CaptureCount, boundary);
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
