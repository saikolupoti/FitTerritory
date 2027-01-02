using FitTerritory.Application.Common;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace FitTerritory.Application.Services;

/// <summary>
/// Land of people who stopped playing becomes free. First it fades and its owner is told; only
/// someone who was told, and still did not walk, loses it. Any saved walk keeps all of it.
/// </summary>
public class LandFade
{
    private readonly IAppDbContext _db;
    private readonly INotificationService _notifications;
    private readonly TerritorySettings _cfg;

    public LandFade(IAppDbContext db, INotificationService notifications, IOptions<TerritorySettings> cfg)
    {
        _db = db;
        _notifications = notifications;
        _cfg = cfg.Value;
    }

    public async Task<(int Told, int Freed)> RunAsync(DateTime now, CancellationToken ct = default)
    {
        if (_cfg.FadeAfterDays <= 0 || _cfg.FreeAfterDays <= _cfg.FadeAfterDays) return (0, 0);
        int grace = _cfg.FreeAfterDays - _cfg.FadeAfterDays;
        var quiet = now.AddDays(-_cfg.FadeAfterDays);
        var over = now.AddDays(-grace);

        await using var transaction = await _db.BeginTransactionAsync();
        // A walk being saved at this moment either keeps the land or comes after this.
        await _db.LockTerritoryClaimsAsync();

        var free = await _db.Users.Where(u => u.LandFadingSince <= over).ToListAsync(ct);
        int freed = 0;
        foreach (var user in free)
        {
            user.LandFadingSince = null;
            var land = await _db.Territories.Where(t => t.OwnerUserId == user.Id).ToListAsync(ct);
            if (land.Count == 0) continue; // rivals took it meanwhile
            freed++;
            _db.Territories.RemoveRange(land);
            _notifications.Notify(user.Id, "LandFreed", "Your land is free now",
                $"You did not walk for {_cfg.FreeAfterDays} days, so anyone can win it. Your points and badges stay. Walk to win land again.");
        }

        var told = await _db.Users.Where(u => u.LandFadingSince == null
            && _db.Territories.Any(t => t.OwnerUserId == u.Id)
            && !_db.Activities.Any(a => a.UserId == u.Id && a.Status == ActivityStatus.Completed && a.EndTime >= quiet)).ToListAsync(ct);
        foreach (var user in told.Except(free))
        {
            user.LandFadingSince = now;
            _notifications.Notify(user.Id, "LandFading", "Your land is fading",
                $"Take a walk within {grace} days to keep it.");
        }

        await _db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        _notifications.SendPendingPushes();
        return (told.Except(free).Count(), freed);
    }
}
