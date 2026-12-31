using FitTerritory.Application.Common;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using FitTerritory.Domain.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using NetTopologySuite.Geometries;

namespace FitTerritory.Application.Services;

public record OldBaseReport(int Bases, int Unchanged, int Smaller, int Removed, double AreaBefore, double AreaAfter);

/// <summary>
/// One-time job: cut privacy zones out of bases claimed before they existed.
/// Set Territory:TrimOldBases to "preview" (only reports) or "apply". Running it again
/// changes nothing more, as long as Jwt:Secret stays the same.
/// </summary>
public class OldBasePrivacy
{
    private readonly IAppDbContext _db;
    private readonly IGeoService _geo;
    private readonly PrivacyZones _zones;
    private readonly INotificationService _notifications;
    private readonly TerritorySettings _cfg;

    public OldBasePrivacy(IAppDbContext db, IGeoService geo, PrivacyZones zones,
        INotificationService notifications, IOptions<TerritorySettings> cfg)
    {
        _db = db;
        _geo = geo;
        _zones = zones;
        _notifications = notifications;
        _cfg = cfg.Value;
    }

    public async Task<OldBaseReport> RunAsync(bool apply)
    {
        await using var transaction = await _db.BeginTransactionAsync();
        await _db.LockTerritoryClaimsAsync();

        var bases = await _db.Territories.ToListAsync();
        // Captured ground was shaped by its previous owners' walks, and history names them.
        var previous = (await _db.Captures.Where(c => c.PreviousOwnerId != null)
                .Select(c => new { c.TerritoryId, UserId = c.PreviousOwnerId!.Value }).Distinct().ToListAsync())
            .ToLookup(c => c.TerritoryId, c => c.UserId);

        var zonesOf = new Dictionary<Guid, IReadOnlyList<Geometry>>();
        var now = DateTime.UtcNow;
        var owners = new HashSet<Guid>();
        int smaller = 0, removed = 0;
        double before = 0, after = 0;

        foreach (var b in bases)
        {
            var zones = new List<Geometry>();
            foreach (var userId in previous[b.Id].Append(b.OwnerUserId).Distinct())
            {
                if (!zonesOf.TryGetValue(userId, out var known))
                    zonesOf[userId] = known = await ZonesAsync(userId);
                zones.AddRange(known);
            }

            double area = _geo.PolygonAreaSqMeters(b.Polygon);
            before += area;
            var all = _zones.Cut(b.Polygon, zones);
            if (area - all.Sum(_geo.PolygonAreaSqMeters) < 1)
            {
                after += area;
                continue;
            }

            var kept = all.Where(p => _geo.PolygonAreaSqMeters(p) >= _cfg.MinRemainAreaSqM).ToList();
            after += kept.Sum(_geo.PolygonAreaSqMeters);
            if (kept.Count == 0) removed++; else smaller++;
            if (!apply) continue;

            owners.Add(b.OwnerUserId);
            if (kept.Count == 0)
            {
                _db.Territories.Remove(b);
                continue;
            }
            b.Polygon = kept[0];
            b.AreaSqM = _geo.PolygonAreaSqMeters(kept[0]);
            b.Version += 1;
            for (int i = 1; i < kept.Count; i++)
                TerritoryService.AddSplitBase(_db, _geo, b, kept[i], i + 1, b.SourceActivityId, now);
        }

        foreach (var owner in owners)
            await _notifications.NotifyAsync(owner, "BasesHidden", "Your bases are more private now",
                "The area around where your walks start and finish is no longer part of your bases. Your points have not changed.");

        if (apply) await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        return new OldBaseReport(bases.Count, bases.Count - smaller - removed, smaller, removed, before, after);
    }

    private async Task<IReadOnlyList<Geometry>> ZonesAsync(Guid userId)
    {
        var routes = await _db.Activities
            .Where(a => a.UserId == userId && a.Status == ActivityStatus.Completed && a.RouteLine != null)
            .Select(a => new { a.RouteLine, a.RouteBreaks })
            .ToListAsync();
        return routes.SelectMany(r => _zones.Around(userId, r.RouteLine!.Coordinates, r.RouteBreaks)).ToList();
    }
}
