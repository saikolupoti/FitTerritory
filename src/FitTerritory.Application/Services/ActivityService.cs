using FitTerritory.Application.Common;
using FitTerritory.Application.Dtos.Activities;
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
    private readonly ActivitySettings _cfg;

    public ActivityService(IAppDbContext db, IGeoService geo, IOptions<ActivitySettings> cfg)
    {
        _db = db;
        _geo = geo;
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
                RecordedAt = p.RecordedAt,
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
        activity.DurationSeconds = (int)(activity.EndTime.Value - activity.StartTime).TotalSeconds;
        activity.RouteLine = _geo.BuildLineString(points);
        activity.DistanceMeters = _geo.TotalDistanceMeters(points);
        activity.IsClosedRoute = IsClosedLoop(points, activity.DistanceMeters, activity.DurationSeconds);

        int earned = (int)(activity.DistanceMeters / 1000.0 * 100);
        if (activity.IsClosedRoute)
            earned += _cfg.ClosedRouteBonus;

        var user = await _db.Users.FindAsync(userId);
        if (user != null)
        {
            user.TotalPoints += earned;
            UpdateStreak(user, DateOnly.FromDateTime(activity.EndTime.Value));
        }

        activity.Status = ActivityStatus.Completed;
        await _db.SaveChangesAsync();

        return Build(activity, earned);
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

    private static CompleteActivityResponse Build(Activity a, int earned) =>
        new(a.Id, a.DistanceMeters, a.DurationSeconds, a.IsClosedRoute, earned, a.Status.ToString());
}
