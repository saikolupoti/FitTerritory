using FitTerritory.Application.Common;
using FitTerritory.Application.Dtos.Progress;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using FitTerritory.Domain.Enums;
using Microsoft.EntityFrameworkCore;

namespace FitTerritory.Application.Services;

// Levels, badges, personal bests and weekly groups. Everything except the weekly score is
// worked out from saved activities, and only from facts that never go down, so a badge once
// earned stays earned.
public class ProgressService : IProgressService
{
    public const int GroupSize = 30;
    private const double PaceMinMeters = 1000; // short bursts would always win "fastest"

    private readonly IAppDbContext _db;

    public ProgressService(IAppDbContext db) => _db = db;

    public async Task<ProgressResponse> GetAsync(Guid userId, int utcOffsetMinutes)
    {
        LocalDay.ValidateOffset(utcOffsetMinutes);
        var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId)
                   ?? throw new AppException("User not found.");

        var mine = CompletedBy(userId);
        var all = await TotalsAsync(mine);

        var now = DateTime.UtcNow;
        var today = LocalDay.Of(now, utcOffsetMinutes);
        var thisWeek = LocalDay.WeekOf(today);
        var lastWeek = thisWeek.AddDays(-7);
        var since = LocalDay.StartUtc(lastWeek, utcOffsetMinutes);
        var recent = (await mine.Where(a => a.EndTime >= since)
                .Select(a => new { a.EndTime, a.DistanceMeters, a.DurationSeconds }).ToListAsync())
            .Select(a => (End: a.EndTime!.Value, a.DistanceMeters, a.DurationSeconds))
            .ToList();

        WeekInfo Week(DateOnly start)
        {
            var days = new double[7];
            int seconds = 0, count = 0;
            foreach (var a in recent)
            {
                int day = LocalDay.Of(a.End, utcOffsetMinutes).DayNumber - start.DayNumber;
                if (day is < 0 or > 6) continue;
                days[day] += a.DistanceMeters;
                seconds += a.DurationSeconds;
                count++;
            }
            return new WeekInfo(start, days.Sum(), seconds, count, days);
        }

        var streak = Levels.StreakOf(user, today);
        return new ProgressResponse(
            Levels.Of(user.TotalPoints), streak,
            new PersonalBests(all?.Longest ?? 0, all?.Seconds ?? 0, all?.Pace),
            Week(thisWeek), Week(lastWeek),
            recent.Where(a => a.End <= now.AddDays(-7)).Sum(a => a.DistanceMeters),
            all?.Count ?? 0, BadgesOf(all, streak.Best));
    }

    public async Task<PlayerBadges?> GetBadgesAsync(Guid userId)
    {
        var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId);
        if (user == null) return null;
        var all = await TotalsAsync(CompletedBy(userId));
        return new PlayerBadges(user.Id, user.Username, BadgesOf(all, Math.Max(user.BestStreak, user.StreakCount))
            .Where(b => b.Value >= b.Target).Select(b => b.Key).ToList());
    }

    private sealed class Totals
    {
        public int Count { get; init; }
        public double Meters { get; init; }
        public double Longest { get; init; }
        public int Seconds { get; init; }
        public double? Pace { get; init; }
        public int Loops { get; init; }
        public int Bases { get; init; }
        public int Captures { get; init; }
    }

    private IQueryable<Activity> CompletedBy(Guid userId) => _db.Activities.AsNoTracking()
        .Where(a => a.UserId == userId && a.Status == ActivityStatus.Completed);

    private static Task<Totals?> TotalsAsync(IQueryable<Activity> mine) =>
        mine.GroupBy(a => 1).Select(g => new Totals
        {
            Count = g.Count(),
            Meters = g.Sum(a => a.DistanceMeters),
            Longest = g.Max(a => a.DistanceMeters),
            Seconds = g.Max(a => a.DurationSeconds),
            Pace = g.Min(a => a.DistanceMeters >= PaceMinMeters && a.DurationSeconds > 0
                ? (double?)(a.DurationSeconds / a.DistanceMeters * 1000) : null),
            Loops = g.Count(a => a.IsClosedRoute),
            // The receipt is never rewritten; bases and their history can disappear.
            Bases = g.Count(a => DbJson.Contains(a.CompletionReceiptJson!, "{\"Territory\":{}}")),
            Captures = g.Count(a => DbJson.Contains(a.CompletionReceiptJson!, "{\"Territory\":{\"Action\":\"Captured\"}}"))
        }).FirstOrDefaultAsync();

    private static BadgeInfo[] BadgesOf(Totals? all, int bestStreak)
    {
        double km = (all?.Meters ?? 0) / 1000, longestKm = (all?.Longest ?? 0) / 1000;
        return
        [
            new("first-walk", all?.Count ?? 0, 1),
            new("first-base", all?.Bases ?? 0, 1),
            new("first-loop", all?.Loops ?? 0, 1),
            new("first-capture", all?.Captures ?? 0, 1),
            new("long-5", longestKm, 5),
            new("long-10", longestKm, 10),
            new("streak-7", bestStreak, 7),
            new("streak-30", bestStreak, 30),
            new("total-25", km, 25),
            new("total-100", km, 100),
            new("total-500", km, 500),
            new("captures-10", all?.Captures ?? 0, 10)
        ];
    }

    public async Task RecordAsync(User user, int points, DateOnly day)
    {
        var week = LocalDay.WeekOf(day);
        // One query, because every other player's save waits while this runs.
        var groups = await _db.WeeklyScores.Where(s => s.WeekStart == week)
            .GroupBy(s => s.GroupNumber)
            .Select(g => new
            {
                Number = g.Key,
                Players = g.Count(),
                Mine = g.Any(s => s.UserId == user.Id),
                MyPoints = g.Sum(s => s.UserId == user.Id ? s.Points : 0)
            })
            .ToListAsync();

        var score = new WeeklyScore { UserId = user.Id, WeekStart = week };
        if (groups.FirstOrDefault(g => g.Mine) is { } mine)
        {
            score.GroupNumber = mine.Number;
            score.Points = mine.MyPoints;
            _db.WeeklyScores.Attach(score);
        }
        else
        {
            score.GroupNumber = groups.Where(g => g.Players < GroupSize).Select(g => g.Number)
                .DefaultIfEmpty(groups.Count == 0 ? 1 : groups.Max(g => g.Number) + 1).Min();
            _db.WeeklyScores.Add(score);
        }
        score.Points += points;
    }

    public async Task<WeeklyGroupResponse> GetWeeklyGroupAsync(Guid userId, int utcOffsetMinutes)
    {
        LocalDay.ValidateOffset(utcOffsetMinutes);
        var week = LocalDay.WeekOf(LocalDay.Of(DateTime.UtcNow, utcOffsetMinutes));
        var previous = week.AddDays(-7);

        // Everyone who shares a group with this player, this week and last week.
        var rows = await (
            from own in _db.WeeklyScores.AsNoTracking()
            where own.UserId == userId && (own.WeekStart == week || own.WeekStart == previous)
            join s in _db.WeeklyScores on new { own.WeekStart, own.GroupNumber } equals new { s.WeekStart, s.GroupNumber }
            select new { s.WeekStart, s.UserId, s.Points, s.User!.Username, s.User.City }).ToListAsync();

        // Equal points share a place.
        List<WeeklyGroupEntry> Rank(DateOnly start)
        {
            var group = rows.Where(r => r.WeekStart == start).ToList();
            return group.OrderByDescending(r => r.Points).ThenBy(r => r.Username, StringComparer.OrdinalIgnoreCase)
                .Select(r => new WeeklyGroupEntry(1 + group.Count(o => o.Points > r.Points), r.UserId, r.Username, r.City, r.Points))
                .ToList();
        }

        var last = Rank(previous);
        var mine = last.FirstOrDefault(e => e.UserId == userId);
        return new WeeklyGroupResponse(week, Rank(week),
            mine == null ? null : new WeeklyResult(mine.Rank, last.Count, mine.Points));
    }
}
