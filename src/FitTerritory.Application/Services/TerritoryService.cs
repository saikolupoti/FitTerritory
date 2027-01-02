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
    private const double MaxNearbyRadiusMeters = 20_000;

    private readonly IAppDbContext _db;
    private readonly IGeoService _geo;
    private readonly PrivacyZones _zones;
    private readonly INotificationService _notifications;
    private readonly IReverseGeocoder _geocoder;
    private readonly TerritorySettings _cfg;
    private readonly ActivitySettings _activityCfg;
    private readonly GeometryFactory _factory =
        NtsGeometryServices.Instance.CreateGeometryFactory(srid: 4326);

    public TerritoryService(
        IAppDbContext db,
        IGeoService geo,
        PrivacyZones zones,
        INotificationService notifications,
        IReverseGeocoder geocoder,
        IOptions<TerritorySettings> cfg,
        IOptions<ActivitySettings> activityCfg)
    {
        _db = db;
        _geo = geo;
        _zones = zones;
        _notifications = notifications;
        _geocoder = geocoder;
        _cfg = cfg.Value;
        _activityCfg = activityCfg.Value;
    }

    public async Task<ClaimPlan> PlanClaimAsync(
        Guid userId, IReadOnlyList<ActivityPoint> points, IReadOnlyList<int>? breaks = null, bool rode = false)
    {
        // The exact walked-track shape (corridor ribbon + interior fill for loops)...
        // A loop that was partly ridden is not closed for them.
        var (areas, loops) = _geo.BuildTrackLand(points, _cfg.CorridorRadiusMeters, breaks, closeEnds: !rode);
        // ...without the places where the person starts and stops.
        var zones = _zones.Around(userId,
            points.Select(p => new Coordinate(p.Longitude, p.Latitude)).ToList(), breaks);
        var visible = zones.Count == 0 ? areas : areas.SelectMany(a => _zones.Cut(a, zones))
            .Where(a => _geo.PolygonAreaSqMeters(a) >= _cfg.MinRemainAreaSqM)
            .OrderByDescending(a => a.Area).ToList();
        if (visible.Count == 0) return new ClaimPlan(visible, areas.Count > 0, null);

        var center = visible[0].Centroid;
        // Loops are measured between the lines walked, so add back the half of the ribbon inside them.
        double rim = _cfg.CorridorRadiusMeters / 111_320;
        var giant = _cfg.GiantLoopSqM <= 0 ? [] : loops
            .Where(l => l.Buffer(rim) is Polygon whole && _geo.PolygonAreaSqMeters(whole) > _cfg.GiantLoopSqM).ToList();
        return new ClaimPlan(visible, false, await _geocoder.CityAsync(center.Y, center.X), giant);
    }

    public async Task<TerritoryResult?> ProcessLoopAsync(
        Activity activity, IReadOnlyList<ActivityPoint> points, ClaimPlan plan, int utcOffsetMinutes = 0)
    {
        var (claims, _, city, loops) = plan;
        var giant = loops ?? [];
        if (claims.Count == 0) return null;
        if (claims.Count == 1) return await ClaimAsync(activity, claims[0], giant, city, utcOffsetMinutes);

        // GPS gaps or hidden places left separate areas. The largest always claims, as for any route. The
        // others claim when they hold enough walking to have been an activity of their own.
        var stretches = RouteGaps.Split(points, activity.RouteBreaks ?? Array.Empty<int>());
        TerritoryResult? main = null;
        for (int i = 0; i < claims.Count; i++)
        {
            if (i > 0 && WalkedInside(claims[i], stretches) < _activityCfg.MinClaimDistanceMeters) continue;

            var result = await ClaimAsync(activity, claims[i], giant, city, utcOffsetMinutes);
            // Later areas must see this one (names, merging with own bases).
            await _db.SaveChangesAsync();
            if (result != null)
                main = main == null ? result : main with
                {
                    BonusPoints = main.BonusPoints + result.BonusPoints,
                    KeptOwnerUsername = main.KeptOwnerUsername ?? result.KeptOwnerUsername,
                    KeptOwners = Math.Max(main.KeptOwners, result.KeptOwners)
                };
        }
        return main;
    }

    // Metres of the route inside an area.
    private double WalkedInside(Polygon area, List<List<ActivityPoint>> stretches)
    {
        var inside = NetTopologySuite.Geometries.Prepared.PreparedGeometryFactory.Prepare(area);
        double sum = 0;
        foreach (var s in stretches)
            for (int i = 1; i < s.Count; i++)
                if (inside.Contains(_factory.CreatePoint(new Coordinate(
                        (s[i - 1].Longitude + s[i].Longitude) / 2, (s[i - 1].Latitude + s[i].Latitude) / 2))))
                    sum += _geo.Haversine(s[i - 1].Latitude, s[i - 1].Longitude, s[i].Latitude, s[i].Longitude);
        return sum;
    }

    // Apply one connected area. The caller owns the transaction and the global lock.
    private async Task<TerritoryResult?> ClaimAsync(
        Activity activity, Polygon claim, IReadOnlyList<Polygon> giant, string? city, int utcOffsetMinutes)
    {
        var challenger = await _db.Users.FindAsync(activity.UserId);
        var now = DateTime.UtcNow;

        var walked = claim;
        var candidates = await _db.Territories
            .Where(t => t.Polygon.Intersects(walked))
            .Include(t => t.Owner)
            .ToListAsync();

        var selfBases = candidates.Where(t => t.OwnerUserId == activity.UserId).ToList();
        var rivals = candidates.Where(t => t.OwnerUserId != activity.UserId).ToList();

        // Co-ownership: the rival's base was claimed moments ago (both out walking
        // at the same time) → share the ground instead of capturing it.
        var shared = rivals
            .Where(t => (now - t.CapturedAt).TotalSeconds <= _cfg.SharedWindowSeconds)
            .ToList();
        var contested = rivals.Except(shared).ToList();

        // Inside a giant loop other players keep their land. Only what was walked over can be taken.
        var keptInside = new List<(Territory Base, double Area)>();
        foreach (var t in contested)
        {
            var inside = giant.SelectMany(loop => _geo.SharedParts(t.Polygon, loop)).ToList();
            double area = inside.Sum(_geo.PolygonAreaSqMeters);
            if (area < 1) continue;
            foreach (var part in inside)
            {
                if (_geo.SafeDifference(claim, part) is not { } rest) return null;
                claim = rest;
            }
            if (area >= _cfg.MinRemainAreaSqM) keptInside.Add((t, area));
        }

        // First yield ground that cannot be taken: bases protected by a cooldown
        // and bases that were barely grazed. Nothing is modified until this is done.
        foreach (var t in contested.ToList())
        {
            bool isProtected = t.CooldownUntil != null && t.CooldownUntil > now;
            if (!isProtected && TakenArea(t, _geo.DifferenceParts(t.Polygon, claim)) >= _cfg.MinTransferAreaSqM)
                continue;

            contested.Remove(t);
            var remaining = _geo.SafeDifference(claim, t.Polygon);
            if (remaining == null) return null; // the whole route lies on ground it cannot take
            claim = remaining;
        }

        // Then take only the portion of each rival base that was actually walked over.
        var captures = new List<(Territory Base, bool Fully, double Overlap)>();
        var merge = new List<Geometry> { claim };
        foreach (var t in contested)
        {
            var parts = _geo.DifferenceParts(t.Polygon, claim);
            double taken = TakenArea(t, parts);
            // Yielding to another base can have cut this one off from the claim.
            if (taken <= 0) continue;

            double overlap = t.AreaSqM > 0 ? Math.Min(1, taken / t.AreaSqM) : 1;
            var kept = parts.Where(p => _geo.PolygonAreaSqMeters(p) >= _cfg.MinRemainAreaSqM).ToList();

            if (kept.Count == 0)
            {
                merge.Add(t.Polygon); // whole base taken
                captures.Add((t, true, overlap));
                continue;
            }

            // Slivers too small to stand alone go to the challenger with the rest.
            merge.AddRange(parts.Except(kept));
            t.Polygon = kept[0];
            t.AreaSqM = _geo.PolygonAreaSqMeters(kept[0]);
            t.Version += 1;
            captures.Add((t, false, overlap));

            // Walking through a base can split it: the owner keeps every piece.
            for (int i = 1; i < kept.Count; i++)
                AddSplitBase(_db, _geo, t, kept[i], i + 1, activity.Id, now);
        }

        // Merge the challenger's own touching bases + captured ground into one.
        selfBases = selfBases.Where(s => s.Polygon.Intersects(claim)).ToList();
        merge.AddRange(selfBases.Select(s => (Geometry)s.Polygon));
        var finalPoly = _geo.SafeUnion(merge) ?? claim;
        double finalArea = _geo.PolygonAreaSqMeters(finalPoly);

        // City comes from where the base actually is, not the user's registration.
        city = string.IsNullOrWhiteSpace(city) ? challenger?.City : city;

        bool captured = captures.Count > 0;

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

        foreach (var c in captures.Where(c => c.Fully)) _db.Territories.Remove(c.Base);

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

        // Fill in a missing profile city, but never overwrite one the user chose.
        if (challenger != null && string.IsNullOrWhiteSpace(challenger.City))
            challenger.City = city;

        // One history entry per rival, so the timeline shows who lost ground.
        foreach (var c in captures)
            AddHistory(_db, survivor.Id, c.Base.OwnerUserId, activity.UserId, activity.Id, c.Overlap, action, now);
        if (!captured)
            AddHistory(_db, survivor.Id, null, activity.UserId, activity.Id, 0, action, now);

        bool freshRival = await CountTakeoversAsync(
            activity.UserId, captures.Select(c => c.Base).ToList(), survivor.Id, now, utcOffsetMinutes);
        // The land changes hands as often as people walk for it, but points for the same rival come
        // once a day, so two accounts cannot pass land back and forth for points.
        bool repeat = captured && !freshRival;
        if (repeat) bonus = 0;

        var rivalName = challenger?.Username ?? "A rival";
        foreach (var (t, fully, _) in captures)
        {
            if (fully)
                _notifications.Notify(t.OwnerUserId, "BaseCaptured", $"{rivalName} took your land",
                    $"\"{t.Name}\" is theirs now. Win it back!", survivor.Id);
            else
                _notifications.Notify(t.OwnerUserId, "BasePartiallyCaptured",
                    $"{rivalName} took part of your land",
                    $"They walked through \"{t.Name}\". Win it back!", survivor.Id);
        }
        foreach (var s in shared)
            _notifications.Notify(s.OwnerUserId, "BaseShared", "Base shared!",
                $"You now share an area with {challenger?.Username ?? "a rival"}.", s.Id);

        var main = captures.OrderByDescending(c => c.Fully).ThenByDescending(c => c.Overlap).FirstOrDefault();
        return new TerritoryResult(action, survivor.Id, survivor.Name, finalArea, bonus,
            Math.Round(main.Overlap * 100, 1), main.Base?.Owner?.Username, repeat,
            keptInside.OrderByDescending(k => k.Area).Select(k => k.Base.Owner?.Username).FirstOrDefault(),
            keptInside.Select(k => k.Base.OwnerUserId).Distinct().Count());
    }

    // The caller holds the claims lock, so no other walk changes these rows meanwhile.
    // True when at least one of these rivals has not given takeover points yet today.
    private async Task<bool> CountTakeoversAsync(
        Guid winnerId, List<Territory> taken, Guid territoryId, DateTime now, int utcOffsetMinutes)
    {
        if (taken.Count == 0) return false;
        bool fresh = false;
        var today = LocalDay.Of(now, utcOffsetMinutes);
        var losers = taken.Select(t => t.OwnerUserId).Distinct().ToList();
        await _db.RivalScores.Where(r => r.WinnerId == winnerId && losers.Contains(r.LoserId)).LoadAsync();
        foreach (var t in taken.OrderBy(t => t.AreaSqM)) // the largest is the one remembered by name
        {
            var score = _db.RivalScores.Local.FirstOrDefault(r => r.WinnerId == winnerId && r.LoserId == t.OwnerUserId);
            if (score == null)
                _db.RivalScores.Add(score = new RivalScore { WinnerId = winnerId, LoserId = t.OwnerUserId });
            score.Count += 1;
            score.LastAt = now;
            score.LastBaseName = t.Name;
            score.LastTerritoryId = territoryId;
            if (score.LastBonusAt is { } last && LocalDay.Of(last, utcOffsetMinutes) >= today) continue;
            score.LastBonusAt = now;
            fresh = true;
        }
        return fresh;
    }

    public async Task<TerritorySummary> RenameAsync(Guid userId, Guid territoryId, string name)
    {
        name = BaseNames.Clean(name);
        await using var transaction = await _db.BeginTransactionAsync();
        // A walk that changes this base at the same moment must not fail because of the new name.
        await _db.LockTerritoryClaimsAsync();
        var t = await _db.Territories.Include(x => x.Owner)
            .FirstOrDefaultAsync(x => x.Id == territoryId && x.OwnerUserId == userId)
            ?? throw new AppException("This land is not yours any more.");
        t.Name = name;
        t.Version += 1;
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        return ToSummary(t);
    }

    public async Task<IReadOnlyList<LostLand>> GetLostAsync(Guid userId)
    {
        var since = DateTime.UtcNow.AddDays(-14);
        var rows = await (
            from r in _db.RivalScores
            where r.LoserId == userId && r.LastAt >= since
                && !_db.RivalScores.Any(mine => mine.WinnerId == userId && mine.LoserId == r.WinnerId && mine.LastAt > r.LastAt)
            join t in _db.Territories on r.LastTerritoryId equals (Guid?)t.Id
            where t.OwnerUserId == r.WinnerId
            orderby r.LastAt descending
            select new { t.Id, r.LastBaseName, t.Owner!.Username, r.LastAt, t.Polygon }).Take(3).ToListAsync();
        return rows.Select(r => new LostLand(r.Id, r.LastBaseName, r.Username, r.LastAt,
            r.Polygon.Centroid.Y, r.Polygon.Centroid.X)).ToList();
    }

    private double TakenArea(Territory t, IReadOnlyList<Polygon> remaining) =>
        Math.Max(0, t.AreaSqM - remaining.Sum(_geo.PolygonAreaSqMeters));

    internal static void AddSplitBase(IAppDbContext db, IGeoService geo,
        Territory source, Polygon part, int number, Guid activityId, DateTime now)
    {
        var suffix = $" (part {number})";
        var name = source.Name.Length + suffix.Length <= 120 ? source.Name + suffix : source.Name;
        var split = new Territory
        {
            Id = Guid.NewGuid(),
            OwnerUserId = source.OwnerUserId,
            SourceActivityId = source.SourceActivityId,
            Name = name,
            Polygon = part,
            AreaSqM = geo.PolygonAreaSqMeters(part),
            City = source.City,
            DistanceBand = source.DistanceBand,
            CapturedAt = source.CapturedAt,
            CooldownUntil = source.CooldownUntil,
            EnergyPoints = source.EnergyPoints,
            CaptureCount = 0,
            Version = 1
        };
        db.Territories.Add(split);
        AddHistory(db, split.Id, null, source.OwnerUserId, activityId, 0, "Split", now);
    }

    private static void AddHistory(
        IAppDbContext db, Guid territoryId, Guid? previousOwnerId, Guid newOwnerId, Guid activityId,
        double overlap, string action, DateTime now) =>
        db.Captures.Add(new Capture
        {
            Id = Guid.NewGuid(),
            TerritoryId = territoryId,
            PreviousOwnerId = previousOwnerId,
            NewOwnerId = newOwnerId,
            ActivityId = activityId,
            OverlapPercentage = Math.Round(overlap * 100, 1),
            Action = action,
            CapturedAt = now
        });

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
        if (!double.IsFinite(lat) || !double.IsFinite(lng) || Math.Abs(lat) > 90 || Math.Abs(lng) > 180)
            throw new AppException("The map position is invalid.");
        radiusMeters = double.IsFinite(radiusMeters) ? Math.Clamp(radiusMeters, 1, MaxNearbyRadiusMeters) : 1000;

        var center = _factory.CreatePoint(new Coordinate(lng, lat));
        // Convert meters to approximate degrees for the bounding filter.
        double radiusDegrees = radiusMeters / 111_320.0;

        var list = await _db.Territories
            // ST_DWithin uses the spatial index; comparing Distance() scans every base.
            .Where(t => t.Polygon.IsWithinDistance(center, radiusDegrees))
            .Include(t => t.Owner)
            .OrderBy(t => t.Polygon.Distance(center))
            .Take(100)
            .ToListAsync();
        return list.Select(ToSummary).ToList();
    }

    public async Task<PlayerTerritories?> GetPlayerAsync(Guid userId)
    {
        var player = await _db.Users.FirstOrDefaultAsync(u => u.Id == userId);
        if (player == null) return null;

        var bases = await _db.Territories
            .Where(t => t.OwnerUserId == userId)
            .Include(t => t.Owner)
            .OrderByDescending(t => t.CapturedAt)
            .Take(100) // the same limit as the nearby map
            .ToListAsync();
        return new PlayerTerritories(player.Id, player.Username, player.City, bases.Select(ToSummary).ToList());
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
            names.TryGetValue(c.NewOwnerId, out var nn) ? nn : "A former player",
            c.OverlapPercentage,
            c.CapturedAt)).ToList();
    }

    private TerritorySummary ToSummary(Territory t)
    {
        var c = t.Polygon.Centroid;
        var boundary = Ring(t.Polygon.ExteriorRing);
        var holes = t.Polygon.InteriorRings.Select(Ring).ToList();
        return new TerritorySummary(
            t.Id, t.Name, t.OwnerUserId, t.Owner?.Username,
            Math.Round(t.AreaSqM, 1), t.DistanceBand, t.City,
            c.Y, c.X, t.CapturedAt, t.CaptureCount, boundary, holes,
            t.Owner?.LandFadingSince != null);

        // GeoJSON order: [lng, lat].
        static IReadOnlyList<double[]> Ring(LineString ring) =>
            ring.Coordinates.Select(c => new[] { c.X, c.Y }).ToList();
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
