using FitTerritory.Application.Dtos.Leaderboards;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using FitTerritory.Domain.Enums;
using Microsoft.EntityFrameworkCore;

namespace FitTerritory.Application.Services;

public class LeaderboardService : ILeaderboardService
{
    private readonly IAppDbContext _db;

    public LeaderboardService(IAppDbContext db) => _db = db;

    public async Task<LeaderboardResult> GetAsync(
        string metric, string scope, string? city, Guid requestingUserId, int limit = 20)
    {
        metric = (metric ?? "points").ToLowerInvariant();
        scope = (scope ?? "global").ToLowerInvariant();
        limit = Math.Clamp(limit, 1, 100);

        // City scope with no explicit city → use the requester's own city.
        if (scope == "city" && string.IsNullOrWhiteSpace(city))
        {
            city = await _db.Users
                .Where(u => u.Id == requestingUserId)
                .Select(u => u.City)
                .FirstOrDefaultAsync();
        }
        bool cityScope = scope == "city";
        city = city?.Trim();
        // No city to rank: say so instead of silently showing global results.
        if (cityScope && string.IsNullOrEmpty(city))
            return new LeaderboardResult(metric, "city", null, new List<LeaderboardEntry>());

        IQueryable<User> users = _db.Users;
        if (cityScope)
        {
            var cityKey = city!.ToLowerInvariant();
            users = users.Where(u => u.City != null && u.City.ToLower() == cityKey);
        }

        List<(Guid Id, string Username, string? City, double Value)> rows;

        switch (metric)
        {
            case "distance":
                // Rejected activities keep their distance for the receipt; never rank it.
                // Totals are grouped once, not looked up separately for every user.
                var totals = _db.Activities
                    .Where(a => a.Status == ActivityStatus.Completed)
                    .GroupBy(a => a.UserId)
                    .Select(g => new { UserId = g.Key, Meters = g.Sum(a => a.DistanceMeters) });
                var dq = from u in users
                         join t in totals on u.Id equals t.UserId into ut
                         from t in ut.DefaultIfEmpty()
                         select new
                         {
                             u.Id,
                             u.Username,
                             u.City,
                             Value = (double?)t.Meters ?? 0
                         };
                rows = (await dq.OrderByDescending(x => x.Value).ThenBy(x => x.Username).Take(limit).ToListAsync())
                    .Select(x => (x.Id, x.Username, (string?)x.City, Math.Round(x.Value / 1000.0, 2)))
                    .ToList();
                break;

            case "bases":
                var bq = from u in users
                         join t in _db.Territories on u.Id equals t.OwnerUserId into gt
                         select new
                         {
                             u.Id,
                             u.Username,
                             u.City,
                             Value = (double)gt.Count()
                         };
                rows = (await bq.OrderByDescending(x => x.Value).ThenBy(x => x.Username).Take(limit).ToListAsync())
                    .Select(x => (x.Id, x.Username, (string?)x.City, x.Value))
                    .ToList();
                break;

            default: // "points"
                metric = "points";
                var pq = users.Select(u => new
                {
                    u.Id,
                    u.Username,
                    u.City,
                    Value = (double)u.TotalPoints
                });
                rows = (await pq.OrderByDescending(x => x.Value).ThenBy(x => x.Username).Take(limit).ToListAsync())
                    .Select(x => (x.Id, x.Username, (string?)x.City, x.Value))
                    .ToList();
                break;
        }

        var entries = rows
            .Select((r, i) => new LeaderboardEntry(i + 1, r.Id, r.Username, r.City, r.Value))
            .ToList();

        return new LeaderboardResult(
            metric, cityScope ? "city" : "global", cityScope ? city : null, entries);
    }
}
