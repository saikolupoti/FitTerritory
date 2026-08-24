using FitTerritory.Application.Common;
using FitTerritory.Application.Dtos.Activities;
using FitTerritory.Application.Dtos.Territories;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using FitTerritory.Domain.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace FitTerritory.Application.Services;

public class ActivityService : IActivityService
{
    private readonly IAppDbContext _db;
    private readonly IGeoService _geo;
    private readonly ITerritoryService _territories;
    private readonly ActivitySettings _cfg;

    public ActivityService(
        IAppDbContext db,
        IGeoService geo,
        ITerritoryService territories,
        IOptions<ActivitySettings> cfg)
    {
        _db = db;
        _geo = geo;
        _territories = territories;
        _cfg = cfg.Value;
    }

    public async Task<Guid> StartAsync(Guid userId, StartActivityRequest request)
    {
        var activity = new Activity
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            ActivityType = request.ActivityType,
            StartTime = DateTime.UtcNow,
            Status = ActivityStatus.Recording
        };

        _db.Activities.Add(activity);
        await _db.SaveChangesAsync();
        return activity.Id;
    }

    public async Task AddPointsAsync(Guid userId, Guid activityId, UploadPointsRequest request)
    {
        var activity = await _db.Activities
            .FirstOrDefaultAsync(a => a.Id == activityId && a.UserId == userId)
            ?? throw new InvalidOperationException("Activity not found.");

        if (activity.Status != ActivityStatus.Recording)
            throw new InvalidOperationException("Activity is not recording.");

        foreach (var p in request.Points)
        {
            _db.ActivityPoints.Add(new ActivityPoint
            {
                ActivityId = activity.Id,
                Latitude = p.Lat,
                Longitude = p.Lng,
                Accuracy = p.Accuracy,
                Speed = p.Speed,
                RecordedAt = ToUtc(p.RecordedAt),
                IsMock = p.IsMock
            });
        }

        await _db.SaveChangesAsync();
    }

    public async Task<CompleteActivityResponse> CompleteAsync(Guid userId, Guid activityId)
    {
        var activity = await _db.Activities
            .FirstOrDefaultAsync(a => a.Id == activityId && a.UserId == userId)
            ?? throw new InvalidOperationException("Activity not found.");

        // Idempotency: if already completed, return the stored result.
        if (activity.Status == ActivityStatus.Completed)
            return Build(activity, 0);

        var rawPoints = await _db.ActivityPoints
            .Where(p => p.ActivityId == activity.Id)
            .OrderBy(p => p.RecordedAt)
            .ToListAsync();

        // Backstop GPS cleaning (client already smooths, this catches the rest).
        var points = CleanPoints(rawPoints);

        activity.EndTime = DateTime.UtcNow;
        activity.RouteLine = _geo.BuildLineString(points);
        activity.DistanceMeters = _geo.TotalDistanceMeters(points);
        // Duration comes from the GPS timestamps (offline-first: points may be
        // uploaded well after recording, so server start/end time is unreliable).
        activity.DurationSeconds = ComputeDurationSeconds(points, activity.StartTime, activity.EndTime.Value);
        activity.IsClosedRoute = IsClosedLoop(points, activity.DistanceMeters, activity.DurationSeconds);

        // Anti-cheat: only human walking/running pace is allowed. Mock points (Draw
        // testing on a laptop) are exempt so the developer can still try the game.
        var user = await _db.Users.FindAsync(userId);
        var reject = CheckSpeed(points, activity.DistanceMeters, activity.DurationSeconds);
        if (reject != null)
        {
            activity.Status = ActivityStatus.Rejected;
            activity.RejectReason = reject;
            await _db.SaveChangesAsync();
            return Build(activity, 0, null, user?.StreakCount ?? 0);
        }

        int earned = (int)(activity.DistanceMeters / 1000.0 * 100);
        if (activity.IsClosedRoute)
            earned += _cfg.ClosedRouteBonus;

        // Any walk of at least the minimum distance claims territory (hex cells
        // along the path; a closed loop also fills the cells it encloses).
        TerritoryResult? territory = null;
        if (activity.DistanceMeters >= _cfg.MinClaimDistanceMeters)
        {
            territory = await _territories.ProcessLoopAsync(activity, points);
            if (territory != null)
                earned += territory.BonusPoints;
        }

        if (user != null)
        {
            user.TotalPoints += earned;
            UpdateStreak(user, DateOnly.FromDateTime(activity.EndTime.Value));
        }

        activity.Status = ActivityStatus.Completed;
        await _db.SaveChangesAsync();

        return Build(activity, earned, territory, user?.StreakCount ?? 0);
    }

    public async Task<IReadOnlyList<ActivityHistoryItem>> GetMineAsync(Guid userId, int limit = 50)
    {
        if (limit <= 0) limit = 50;

        var activities = await _db.Activities
            .Where(a => a.UserId == userId && a.Status == ActivityStatus.Completed)
            .OrderByDescending(a => a.EndTime ?? a.StartTime)
            .Take(limit)
            .Select(a => new
            {
                a.Id,
                a.ActivityType,
                a.DistanceMeters,
                a.DurationSeconds,
                a.IsClosedRoute,
                a.Status,
                a.StartTime,
                a.EndTime,
                a.RouteLine
            })
            .ToListAsync();

        return activities.Select(a => new ActivityHistoryItem(
            a.Id,
            (int)a.ActivityType,
            a.DistanceMeters,
            a.DurationSeconds,
            a.IsClosedRoute,
            a.Status.ToString(),
            a.StartTime,
            a.EndTime,
            a.RouteLine?.Coordinates
                .Select(c => new[] { c.X, c.Y })
                .ToList() ?? new List<double[]>()))
            .ToList();
    }

    // Drop unreliable GPS readings before building geometry/distance: readings
    // with poor accuracy, and teleport outliers (implausible jump speed from the
    // last kept point). Mock (Draw) walks are returned untouched. Falls back to
    // the raw list if cleaning would leave too few points to form a route.
    private List<ActivityPoint> CleanPoints(List<ActivityPoint> points)
    {
        if (points.Count < 2 || points.All(p => p.IsMock)) return points;

        var kept = new List<ActivityPoint>();
        ActivityPoint? last = null;
        foreach (var p in points)
        {
            if (!p.IsMock && p.Accuracy > 0 && p.Accuracy > _cfg.MaxAccuracyMeters)
                continue;

            if (last != null)
            {
                double d = _geo.Haversine(last.Latitude, last.Longitude, p.Latitude, p.Longitude);
                double dt = Math.Max(1.0, (p.RecordedAt - last.RecordedAt).TotalSeconds);
                if (d / dt > _cfg.MaxJumpSpeedMps) continue; // teleport spike
            }

            kept.Add(p);
            last = p;
        }

        return kept.Count >= 2 ? kept : points;
    }

    // Returns a rejection reason if the average speed is implausibly fast for
    // walking/running (i.e. cycling or driving), or null if the activity is valid.
    private string? CheckSpeed(IReadOnlyList<ActivityPoint> points, double distance, int duration)
    {
        if (points.Count == 0) return null;
        // Exempt developer test walks drawn on the map (all points flagged mock).
        if (points.All(p => p.IsMock)) return null;
        if (duration <= 0 || distance <= 0) return null;

        double avgSpeed = distance / duration; // m/s
        if (avgSpeed > _cfg.MaxSpeedMps)
            return $"Average speed {avgSpeed:F1} m/s exceeds the walking/running limit " +
                   $"of {_cfg.MaxSpeedMps:F0} m/s. Only walking and running count.";

        return null;
    }

    // Prefer the span of recorded GPS timestamps; fall back to server times.
    private static int ComputeDurationSeconds(
        IReadOnlyList<ActivityPoint> points, DateTime startTime, DateTime endTime)
    {
        if (points.Count >= 2)
        {
            var span = (points[^1].RecordedAt - points[0].RecordedAt).TotalSeconds;
            if (span > 0) return (int)span;
        }
        return (int)(endTime - startTime).TotalSeconds;
    }

    private bool IsClosedLoop(IReadOnlyList<ActivityPoint> points, double distance, int duration)
    {
        if (points.Count < 3) return false;
        if (distance < _cfg.MinLoopDistanceMeters) return false;
        if (duration < _cfg.MinLoopDurationSeconds) return false;

        var gap = _geo.Haversine(
            points[0].Latitude, points[0].Longitude,
            points[^1].Latitude, points[^1].Longitude);

        return gap <= _cfg.ClosureThresholdMeters;
    }

    private static void UpdateStreak(User user, DateOnly today)
    {
        if (user.LastActivityDate == today) return;

        user.StreakCount = user.LastActivityDate == today.AddDays(-1)
            ? user.StreakCount + 1
            : 1;
        user.LastActivityDate = today;
    }

    // Npgsql 'timestamp with time zone' requires DateTime.Kind == Utc.
    // Client-supplied timestamps may arrive as Unspecified/Local, so normalize.
    private static DateTime ToUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
    };

    private static CompleteActivityResponse Build(
        Activity a, int earned, TerritoryResult? territory = null, int streak = 0) =>
        new(a.Id, a.DistanceMeters, a.DurationSeconds, a.IsClosedRoute, earned,
            a.Status.ToString(), territory, streak, a.RejectReason);
}
