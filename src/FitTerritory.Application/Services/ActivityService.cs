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

        var points = await _db.ActivityPoints
            .Where(p => p.ActivityId == activity.Id)
            .OrderBy(p => p.RecordedAt)
            .ToListAsync();

        activity.EndTime = DateTime.UtcNow;
        activity.RouteLine = _geo.BuildLineString(points);
        activity.DistanceMeters = _geo.TotalDistanceMeters(points);
        // Duration comes from the GPS timestamps (offline-first: points may be
        // uploaded well after recording, so server start/end time is unreliable).
        activity.DurationSeconds = ComputeDurationSeconds(points, activity.StartTime, activity.EndTime.Value);
        activity.IsClosedRoute = IsClosedLoop(points, activity.DistanceMeters, activity.DurationSeconds);

        int earned = (int)(activity.DistanceMeters / 1000.0 * 100);
        if (activity.IsClosedRoute)
            earned += _cfg.ClosedRouteBonus;

        // Phase 2: a valid loop creates a territory (base) owned by the runner.
        TerritoryResult? territory = null;
        if (activity.IsClosedRoute)
        {
            territory = await _territories.ProcessLoopAsync(activity, points);
            if (territory != null)
                earned += territory.BonusPoints;
        }

        var user = await _db.Users.FindAsync(userId);
        if (user != null)
        {
            user.TotalPoints += earned;
            UpdateStreak(user, DateOnly.FromDateTime(activity.EndTime.Value));
        }

        activity.Status = ActivityStatus.Completed;
        await _db.SaveChangesAsync();

        return Build(activity, earned, territory);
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

    private static CompleteActivityResponse Build(Activity a, int earned, TerritoryResult? territory = null) =>
        new(a.Id, a.DistanceMeters, a.DurationSeconds, a.IsClosedRoute, earned, a.Status.ToString(), territory);
}
