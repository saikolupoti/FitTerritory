using FitTerritory.Application.Dtos.Leaderboards;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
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
        bool cityScope = scope == "city" && !string.IsNullOrWhiteSpace(city);

        IQueryable<User> users = _db.Users;
        if (cityScope) users = users.Where(u => u.City == city);

        List<(Guid Id, string Username, string? City, double Value)> rows;

        switch (metric)
        {
            case "distance":
                var dq = from u in users
                         join a in _db.Activities on u.Id equals a.UserId into ga
                         select new
                         {
                             u.Id,
                             u.Username,
                             u.City,
                             Value = ga.Sum(x => (double?)x.DistanceMeters) ?? 0
                         };
                rows = (await dq.OrderByDescending(x => x.Value).Take(limit).ToListAsync())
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
                rows = (await bq.OrderByDescending(x => x.Value).Take(limit).ToListAsync())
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
                rows = (await pq.OrderByDescending(x => x.Value).Take(limit).ToListAsync())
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
