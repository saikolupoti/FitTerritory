using System.Text.Json;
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
    private readonly INotificationService _notifications;
    private readonly ActivitySettings _cfg;

    public ActivityService(
        IAppDbContext db,
        IGeoService geo,
        ITerritoryService territories,
        INotificationService notifications,
        IOptions<ActivitySettings> cfg)
    {
        _db = db;
        _geo = geo;
        _territories = territories;
        _notifications = notifications;
        _cfg = cfg.Value;
    }

    public async Task<Guid> StartAsync(Guid userId, StartActivityRequest request)
    {
        if (request.ClientActivityId == Guid.Empty || !Enum.IsDefined(request.ActivityType))
            throw new InvalidOperationException("A valid activity type and non-empty client activity ID are required.");

        var activityId = request.ClientActivityId ?? Guid.NewGuid();
        await using var transaction = await _db.BeginTransactionAsync();
        await _db.LockActivityAsync(activityId);
        var existing = await _db.Activities.FirstOrDefaultAsync(a => a.Id == activityId);
        if (existing != null)
        {
            if (existing.UserId != userId)
                throw new InvalidOperationException("Client activity ID is unavailable.");
            await transaction.CommitAsync();
            return existing.Id;
        }

        var activity = new Activity
        {
            Id = activityId,
            UserId = userId,
            ActivityType = request.ActivityType,
            StartTime = DateTime.UtcNow,
            Status = ActivityStatus.Recording
        };

        _db.Activities.Add(activity);
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        return activity.Id;
    }

    public async Task AddPointsAsync(Guid userId, Guid activityId, UploadPointsRequest request, bool replace = false)
    {
        await using var transaction = await _db.BeginTransactionAsync();
        await _db.LockActivityAsync(activityId);
        var activity = await _db.Activities
            .FirstOrDefaultAsync(a => a.Id == activityId && a.UserId == userId)
            ?? throw new InvalidOperationException("Activity not found.");

        if (activity.Status != ActivityStatus.Recording)
            throw new InvalidOperationException("Activity is not recording.");

        if (request.Points is null || request.Points.Count == 0)
            throw new InvalidOperationException("At least one GPS point is required.");

        if (request.Points.Any(p =>
            !double.IsFinite(p.Lat) || !double.IsFinite(p.Lng) ||
            p.Lat < -90 || p.Lat > 90 || p.Lng < -180 || p.Lng > 180 ||
            !double.IsFinite(p.Accuracy) || !double.IsFinite(p.Speed)))
            throw new InvalidOperationException("GPS coordinates are invalid.");

        if (!_cfg.AllowMockActivities && request.Points.Any(p => p.IsMock))
            throw new InvalidOperationException("Mock activities are disabled on this server.");

        // PUT replaces the final batch so retrying a lost upload response cannot append it twice.
        if (replace)
        {
            var existing = await _db.ActivityPoints.Where(p => p.ActivityId == activity.Id).ToListAsync();
            _db.ActivityPoints.RemoveRange(existing);
        }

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
        await transaction.CommitAsync();
    }

    public async Task<CompleteActivityResponse> CompleteAsync(Guid userId, Guid activityId)
    {
        await using var transaction = await _db.BeginTransactionAsync();
        await _db.LockActivityAsync(activityId);
        var activity = await _db.Activities
            .FirstOrDefaultAsync(a => a.Id == activityId && a.UserId == userId)
            ?? throw new InvalidOperationException("Activity not found.");

        if (activity.Status is ActivityStatus.Completed or ActivityStatus.Rejected)
        {
            var replay = activity.CompletionReceiptJson is { } json
                ? (JsonSerializer.Deserialize<CompleteActivityResponse>(json)
                    ?? throw new JsonException("The stored completion receipt is invalid.")) with { IsReplay = true }
                : Build(activity, 0,
                    note: "The original reward receipt is unavailable for this older activity. Points, territory and streak shown here are not the original reward.",
                    isReplay: true) with { HasOriginalReceipt = false };
            await transaction.CommitAsync();
            return replay;
        }

        await _db.LockTerritoryClaimsAsync();

        var rawPoints = await _db.ActivityPoints
            .Where(p => p.ActivityId == activity.Id)
            .OrderBy(p => p.RecordedAt)
            .ThenBy(p => p.Id)
            .ToListAsync();

        // Backstop GPS cleaning (client already smooths, this catches the rest).
        var points = CleanPoints(rawPoints);

        // Anti-cheat: keep the walk/run portion and trim any vehicle tail (e.g.
        // the user forgot to stop the timer and biked home). Foot movement — walk
        // or run, or a mix of both — is kept; sustained vehicle speed is dropped.
        points = TrimVehicleTail(points, out double trimmedMeters, out bool wasTrimmed);

        activity.EndTime = DateTime.UtcNow;
        activity.RouteLine = _geo.BuildLineString(points);
        activity.DistanceMeters = _geo.TotalDistanceMeters(points);
        // Duration comes from the GPS timestamps (offline-first: points may be
        // uploaded well after recording, so server start/end time is unreliable).
        activity.DurationSeconds = ComputeDurationSeconds(points, activity.StartTime, activity.EndTime.Value);
        activity.IsClosedRoute = IsClosedLoop(points, activity.DistanceMeters, activity.DurationSeconds);

        string? note = wasTrimmed
            ? $"About {trimmedMeters / 1000.0:F2} km looked like vehicle travel and wasn't counted — only your walk/run earns a base."
            : null;

        // Mock points are exempt only on an explicitly opted-in development server.
        var user = await _db.Users.FindAsync(userId);
        var reject = !_cfg.AllowMockActivities && rawPoints.Any(p => p.IsMock)
            ? "Mock activities are disabled on this server."
            : points.Count < 2 || activity.DistanceMeters <= 0
            ? "No usable walking route was recorded. This activity earned no points or territory."
            : CheckSpeed(points, activity.DistanceMeters, activity.DurationSeconds);
        if (reject != null)
        {
            activity.Status = ActivityStatus.Rejected;
            activity.RejectReason = reject;
            var rejectedReceipt = Build(activity, 0, null, user?.StreakCount ?? 0, note);
            activity.CompletionReceiptJson = JsonSerializer.Serialize(rejectedReceipt);
            await _db.SaveChangesAsync();
            await transaction.CommitAsync();
            return rejectedReceipt;
        }

        int earned = (int)(activity.DistanceMeters / 1000.0 * 100);
        if (activity.IsClosedRoute)
            earned += _cfg.ClosedRouteBonus;

        // Open walks claim a ribbon; genuine loops also fill the enclosed area.
        TerritoryResult? territory = null;
        if (activity.DistanceMeters >= _cfg.MinClaimDistanceMeters)
        {
            territory = await _territories.ProcessLoopAsync(activity, points);
            if (territory != null)
                earned += territory.BonusPoints;
        }

        if (territory == null)
        {
            var reason = activity.DistanceMeters < _cfg.MinClaimDistanceMeters
                ? $"No territory claimed: the accepted distance is below the {_cfg.MinClaimDistanceMeters:0.##} m minimum. Open routes count too; a loop is not required."
                : "No territory claimed: a usable territory could not be formed from the accepted route.";
            note = string.IsNullOrEmpty(note) ? reason : $"{note} {reason}";
        }

        if (user != null)
        {
            user.TotalPoints += earned;
            UpdateStreak(user, DateOnly.FromDateTime(activity.EndTime.Value));
        }

        activity.Status = ActivityStatus.Completed;
        var receipt = Build(activity, earned, territory, user?.StreakCount ?? 0, note);
        activity.CompletionReceiptJson = JsonSerializer.Serialize(receipt);
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        await _notifications.SendPendingPushesAsync();
        return receipt;
    }

    public async Task<ActivitySummaryResponse> GetSummaryAsync(Guid userId, DateTimeOffset from, DateTimeOffset to)
    {
        if (to <= from || (to - from).TotalHours > 26)
            throw new InvalidOperationException("Choose a valid day interval of no more than 26 hours.");

        var start = from.UtcDateTime;
        var end = to.UtcDateTime;
        return await _db.Activities.AsNoTracking()
            .Where(a => a.UserId == userId && a.Status == ActivityStatus.Completed)
            .GroupBy(a => 1)
            .Select(g => new ActivitySummaryResponse(
                g.Sum(a => a.EndTime >= start && a.EndTime < end ? a.DistanceMeters : 0),
                g.Sum(a => a.EndTime >= start && a.EndTime < end ? a.DurationSeconds : 0),
                g.Count(a => a.EndTime >= start && a.EndTime < end),
                g.Sum(a => a.DistanceMeters),
                g.Count()))
            .FirstOrDefaultAsync() ?? new ActivitySummaryResponse(0, 0, 0, 0, 0);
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
    // last kept point). Only explicitly permitted developer walks bypass cleaning.
    private List<ActivityPoint> CleanPoints(List<ActivityPoint> points)
    {
        if (_cfg.AllowMockActivities && points.All(p => p.IsMock)) return points;

        var kept = new List<ActivityPoint>();
        ActivityPoint? last = null;
        foreach (var p in points)
        {
            if (!double.IsFinite(p.Latitude) || !double.IsFinite(p.Longitude) ||
                p.Latitude < -90 || p.Latitude > 90 || p.Longitude < -180 || p.Longitude > 180 ||
                !double.IsFinite(p.Accuracy) || p.Accuracy > _cfg.MaxAccuracyMeters)
                continue;

            if (last != null)
            {
                double d = _geo.Haversine(last.Latitude, last.Longitude, p.Latitude, p.Longitude);
                double dt = (p.RecordedAt - last.RecordedAt).TotalSeconds;
                if (dt <= 0) continue;
                if (d / dt > _cfg.MaxJumpSpeedMps) continue; // teleport spike
            }

            kept.Add(p);
            last = p;
        }

        return kept;
    }

    // Anti-cheat trim: separate the human (walk/run) portion of a route from a
    // vehicle tail. Real feet — walking or running or a mix — never sustain more
    // than VehicleSpeedMps; if the user rides a bike/car (often because they
    // forgot to stop the timer), the ride is cut off and only the foot portion
    // before it is kept. Uses a rolling time window so a single GPS spike or a
    // brief downhill sprint is forgiven. Mock (Draw) walks are never trimmed.
    private List<ActivityPoint> TrimVehicleTail(
        List<ActivityPoint> pts, out double trimmedMeters, out bool trimmed)
    {
        trimmedMeters = 0;
        trimmed = false;
        if (pts.Count < 4 || (_cfg.AllowMockActivities && pts.All(p => p.IsMock))) return pts;

        double ceiling = _cfg.VehicleSpeedMps;
        double window = _cfg.SpeedWindowSeconds;
        int n = pts.Count;

        int onset = -1;
        for (int i = 1; i < n; i++)
        {
            // Grow a trailing window of ~SpeedWindowSeconds ending at point i.
            int j = i;
            while (j > 0 && (pts[i].RecordedAt - pts[j - 1].RecordedAt).TotalSeconds <= window)
                j--;

            double dt = (pts[i].RecordedAt - pts[j].RecordedAt).TotalSeconds;
            if (dt < 5) continue; // too short a window to judge speed reliably

            double windowSpeed = PathDistance(pts, j, i) / dt;
            if (windowSpeed <= ceiling) continue;

            // Confirm it's a sustained ride, not a momentary blip: the remainder
            // of the route from the window start must average vehicle-ish speed.
            double remDt = (pts[n - 1].RecordedAt - pts[j].RecordedAt).TotalSeconds;
            if (remDt <= 0) continue;
            double remSpeed = PathDistance(pts, j, n - 1) / remDt;
            if (remSpeed <= ceiling * 0.6) continue;

            onset = j; // window start = last foot position before the ride
            break;
        }

        if (onset < 0) return pts;

        trimmedMeters = PathDistance(pts, onset, n - 1);
        var kept = pts.Take(onset + 1).ToList();
        trimmed = true;
        return kept;
    }

    // Cumulative great-circle distance (m) along points[from..to] inclusive.
    private double PathDistance(IReadOnlyList<ActivityPoint> pts, int from, int to)
    {
        double d = 0;
        for (int i = from + 1; i <= to; i++)
            d += _geo.Haversine(pts[i - 1].Latitude, pts[i - 1].Longitude, pts[i].Latitude, pts[i].Longitude);
        return d;
    }

    // Returns a rejection reason if the average speed is implausibly fast for
    // walking/running (i.e. cycling or driving), or null if the activity is valid.
    private string? CheckSpeed(IReadOnlyList<ActivityPoint> points, double distance, int duration)
    {
        if (points.Count == 0) return null;
        // Exempt developer test walks drawn on the map (all points flagged mock).
        if (_cfg.AllowMockActivities && points.All(p => p.IsMock)) return null;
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
        Activity a, int earned, TerritoryResult? territory = null, int streak = 0, string? note = null,
        bool isReplay = false) =>
        new(a.Id, a.DistanceMeters, a.DurationSeconds, a.IsClosedRoute, earned,
            a.Status.ToString(), territory, streak, a.RejectReason, note,
            a.RouteLine?.Coordinates.Select(c => new[] { c.X, c.Y }).ToList(), isReplay);
}
