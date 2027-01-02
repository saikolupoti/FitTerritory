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
    private readonly IProgressService _progress;
    private readonly ActivitySettings _cfg;

    public ActivityService(
        IAppDbContext db,
        IGeoService geo,
        ITerritoryService territories,
        INotificationService notifications,
        IProgressService progress,
        IOptions<ActivitySettings> cfg)
    {
        _db = db;
        _geo = geo;
        _territories = territories;
        _notifications = notifications;
        _progress = progress;
        _cfg = cfg.Value;
    }

    public async Task<Guid> StartAsync(Guid userId, StartActivityRequest request)
    {
        if (request.ClientActivityId == Guid.Empty || !Enum.IsDefined(request.ActivityType))
            throw new AppException("A valid activity type and non-empty client activity ID are required.");

        var activityId = request.ClientActivityId ?? Guid.NewGuid();
        await using var transaction = await _db.BeginTransactionAsync();
        await _db.LockActivityAsync(activityId);
        var existing = await _db.Activities.FirstOrDefaultAsync(a => a.Id == activityId);
        if (existing != null)
        {
            if (existing.UserId != userId)
                throw new AppException("Client activity ID is unavailable.");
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
            ?? throw new AppException("Activity not found.");

        if (activity.Status != ActivityStatus.Recording)
            throw new AppException("Activity is not recording.");

        if (request.Points is null || request.Points.Count == 0)
            throw new AppException("At least one GPS point is required.");

        if (request.Points.Any(p =>
            !double.IsFinite(p.Lat) || !double.IsFinite(p.Lng) ||
            p.Lat < -90 || p.Lat > 90 || p.Lng < -180 || p.Lng > 180 ||
            !double.IsFinite(p.Accuracy) || !double.IsFinite(p.Speed)))
            throw new AppException("GPS coordinates are invalid.");

        // Tolerate a wrong phone clock, but not recordings from the future.
        var latest = DateTime.UtcNow.AddDays(1);
        if (request.Points.Any(p => ToUtc(p.RecordedAt) > latest))
            throw new AppException("GPS timestamps are in the future. Check your device clock.");

        if (!_cfg.AllowMockActivities && request.Points.Any(p => p.IsMock))
            throw new AppException("Mock activities are disabled on this server.");

        int stored = replace ? 0 : await _db.ActivityPoints.CountAsync(p => p.ActivityId == activity.Id);
        if (stored + request.Points.Count > _cfg.MaxPointsPerActivity)
            throw new AppException($"An activity can have at most {_cfg.MaxPointsPerActivity} GPS points.");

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

        if (replace) await StoreRawTrackAsync(activity.Id, request.RawTrack);

        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
    }

    // Original readings are a bonus for later improvements, so a missing or unusable
    // set never stops the activity itself from being saved.
    private async Task StoreRawTrackAsync(Guid activityId, List<double?[]>? readings)
    {
        bool usable = readings is { Count: > 0 } && readings.Count <= _cfg.MaxRawReadings &&
            readings.All(r => r is { Length: 5 } && r[0] > 0 &&
                r[1] is >= -90 and <= 90 && r[2] is >= -180 and <= 180 && r[3] >= 0);

        var stored = await _db.ActivityRawTracks.FindAsync(activityId);
        if (!usable)
        {
            if (stored != null) _db.ActivityRawTracks.Remove(stored);
            return;
        }
        if (stored == null)
            _db.ActivityRawTracks.Add(stored = new ActivityRawTrack { ActivityId = activityId });
        stored.ReadingsJson = JsonSerializer.Serialize(readings);
    }

    public async Task<CompleteActivityResponse> CompleteAsync(
        Guid userId, Guid activityId, int utcOffsetMinutes = 0, int pausedSeconds = 0)
    {
        LocalDay.ValidateOffset(utcOffsetMinutes);
        await using var transaction = await _db.BeginTransactionAsync();
        await _db.LockActivityAsync(activityId);
        var activity = await _db.Activities
            .FirstOrDefaultAsync(a => a.Id == activityId && a.UserId == userId)
            ?? throw new AppException("Activity not found.");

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

        var rawPoints = await _db.ActivityPoints
            .Where(p => p.ActivityId == activity.Id)
            .OrderBy(p => p.RecordedAt)
            .ThenBy(p => p.Id)
            .ToListAsync();

        // Backstop GPS cleaning (client already smooths, this catches the rest).
        var points = CleanPoints(rawPoints);

        // Anti-cheat: keep the walks and runs and drop vehicle travel (e.g. the user forgot
        // to stop the timer and biked home). Foot movement before and after a ride is kept.
        double trimmedMeters = 0;
        var rides = Array.Empty<int>(); // where a ride was cut out between two kept parts
        bool onlyRide = false;
        if (!IsPermittedMock(points))
        {
            var (foot, cuts) = VehicleTrimmer.KeepFoot(points, _cfg,
                (a, b) => _geo.Haversine(a.Latitude, a.Longitude, b.Latitude, b.Longitude),
                out trimmedMeters);
            // Nothing worth keeping beside the ride: save it whole, so the player sees what was refused.
            onlyRide = trimmedMeters > 0 && _geo.TotalDistanceMeters(foot, cuts) < _cfg.MinFootMeters;
            if (onlyRide) trimmedMeters = 0;
            else (points, rides) = (foot, cuts);
        }

        // The activity happened when it was recorded, not when it was uploaded.
        var now = DateTime.UtcNow;
        activity.EndTime = now;
        if (points.Count >= 2)
        {
            activity.StartTime = points[0].RecordedAt;
            activity.EndTime = points[^1].RecordedAt < now ? points[^1].RecordedAt : now;
        }
        activity.RouteLine = _geo.BuildLineString(points);
        var breaks = IsPermittedMock(points) ? Array.Empty<int>() : RouteGaps.Find(points, _cfg,
            (a, b) => _geo.Haversine(a.Latitude, a.Longitude, b.Latitude, b.Longitude));
        breaks = breaks.Union(rides).Order().ToArray();
        activity.RouteBreaks = breaks.Length > 0 ? breaks : null;
        activity.DistanceMeters = _geo.TotalDistanceMeters(points, breaks);
        activity.DurationSeconds = ComputeDurationSeconds(points, activity.StartTime, activity.EndTime.Value);
        activity.DurationSeconds -= (int)rides.Sum(i => (points[i].RecordedAt - points[i - 1].RecordedAt).TotalSeconds);
        // Time the user paused is not activity time. A false value only hurts the
        // sender: less time means a higher average speed.
        activity.DurationSeconds -= Math.Clamp(pausedSeconds, 0, Math.Max(0, activity.DurationSeconds - 1));
        // Riding back to the start does not close a loop.
        activity.IsClosedRoute = rides.Length == 0 && IsClosedLoop(points, activity.DistanceMeters, activity.DurationSeconds);

        string? note = trimmedMeters > 0
            ? $"Part of this looked like a ride, so {trimmedMeters / 1000.0:F2} km wasn't counted. Your walking and running still counts."
            : null;
        if (breaks.Length > rides.Length)
            note = (note == null ? "" : note + " ") +
                "GPS was paused or lost for part of this route. That part isn't drawn or counted.";

        var unfair = await CheckFairPlayAsync(activity, points, onlyRide);

        // Resolved before the shared lock: a slow lookup must not block other users.
        bool tooManyGaps = breaks.Length > _cfg.MaxRouteGaps;
        // A walk kept back for more than a day must not change today's map.
        bool late = points.Count > 0 && !IsPermittedMock(points) &&
            now - points[^1].RecordedAt > TimeSpan.FromHours(_cfg.LandWithinHours);
        bool canClaim = !late && !tooManyGaps && unfair == null && activity.DistanceMeters >= _cfg.MinClaimDistanceMeters;
        var plan = canClaim ? await _territories.PlanClaimAsync(userId, points, breaks, rides.Length > 0) : null;

        await _db.LockTerritoryClaimsAsync();

        // Mock points are exempt only on an explicitly opted-in development server.
        var user = await _db.Users.FindAsync(userId);
        var reject = !_cfg.AllowMockActivities && rawPoints.Any(p => p.IsMock)
            ? "Mock activities are disabled on this server."
            : points.Count < 2 || activity.DistanceMeters <= 0
            ? "No usable walking route was recorded. This activity earned no points or territory."
            : tooManyGaps
            ? "GPS was lost too many times to measure this route."
            : (unfair == null ? CheckSpeed(points, activity.DistanceMeters, activity.DurationSeconds) : null)
                ?? await CheckRecordingTimeAsync(activity, points, now);
        if (reject == null && unfair is { } problem)
            (activity.RejectCode, reject) = problem;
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
        if (activity.IsClosedRoute && !late)
            earned += _cfg.ClosedRouteBonus;

        // Open walks claim a ribbon; genuine loops also fill the enclosed area.
        TerritoryResult? territory = null;
        if (plan != null)
        {
            territory = await _territories.ProcessLoopAsync(activity, points, plan, utcOffsetMinutes);
            if (territory != null)
                earned += territory.BonusPoints;
        }

        if (territory == null)
        {
            var reason = late
                ? $"No territory claimed: this walk arrived more than {_cfg.LandWithinHours:0} hours after it ended, so it earned points for distance only."
                : !canClaim
                ? $"No territory claimed: the accepted distance is below the {_cfg.MinClaimDistanceMeters:0.##} m minimum. Open routes count too; a loop is not required."
                : plan is { HiddenAll: true }
                ? "No territory claimed: to keep your home private, the area around where you start and finish never becomes a base, and this route stayed inside it. Your distance and points still count."
                : "No territory claimed: a usable territory could not be formed from the accepted route.";
            note = string.IsNullOrEmpty(note) ? reason : $"{note} {reason}";
        }

        int streak = 0;
        if (user != null)
        {
            user.TotalPoints += earned;
            var day = LocalDay.Of(activity.EndTime.Value, utcOffsetMinutes);
            // Short walks add up: the day counts once they reach the distance together.
            var (from, to) = (LocalDay.StartUtc(day, utcOffsetMinutes), LocalDay.StartUtc(day.AddDays(1), utcOffsetMinutes));
            double today = activity.DistanceMeters + await _db.Activities
                .Where(a => a.UserId == userId && a.Id != activity.Id && a.Status == ActivityStatus.Completed
                    && a.EndTime >= from && a.EndTime < to)
                .SumAsync(a => a.DistanceMeters);
            if (today >= LocalDay.StreakMeters)
                (user.StreakCount, user.LastActivityDate, user.LastRestDay) = LocalDay.Advance(
                    user.StreakCount, user.LastActivityDate, user.LastRestDay, day);
            user.BestStreak = Math.Max(user.BestStreak, user.StreakCount);
            user.LandFadingSince = null;
            streak = LocalDay.Current(user.StreakCount, user.LastActivityDate, user.LastRestDay, day);
            await _progress.RecordAsync(user, earned, day);
        }

        activity.Status = ActivityStatus.Completed;
        var receipt = Build(activity, earned, territory, streak, note);
        activity.CompletionReceiptJson = JsonSerializer.Serialize(receipt);
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        _notifications.SendPendingPushes();
        return receipt;
    }

    public async Task<ActivitySummaryResponse> GetSummaryAsync(Guid userId, DateTimeOffset from, DateTimeOffset to)
    {
        if (to <= from || (to - from).TotalHours > 26)
            throw new AppException("Choose a valid day interval of no more than 26 hours.");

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
        limit = limit <= 0 ? 50 : Math.Min(limit, 100);

        var activities = await _db.Activities
            .Where(a => a.UserId == userId && (a.Status == ActivityStatus.Completed || a.RejectCode != null))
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
                a.RouteLine,
                a.RouteBreaks,
                a.RejectCode,
                a.RejectReason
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
                .ToList() ?? new List<double[]>(),
            a.RouteBreaks,
            a.RejectCode,
            a.RejectReason))
            .ToList();
    }

    // Drop unreliable GPS readings before building geometry/distance: readings
    // with poor accuracy, and teleport outliers (implausible jump speed from the
    // last kept point). Only explicitly permitted developer walks bypass cleaning.
    private List<ActivityPoint> CleanPoints(List<ActivityPoint> points)
    {
        if (IsPermittedMock(points)) return points;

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
                // After a gap they may have driven elsewhere; that stretch is not counted.
                if (dt <= _cfg.RouteGapSeconds && d / dt > _cfg.MaxJumpSpeedMps) continue; // teleport spike
            }

            kept.Add(p);
            last = p;
        }

        return kept;
    }

    // Returns a rejection reason if the average speed is implausibly fast for
    // walking/running (i.e. cycling or driving), or null if the activity is valid.
    private string? CheckSpeed(IReadOnlyList<ActivityPoint> points, double distance, int duration)
    {
        if (points.Count == 0) return null;
        if (IsPermittedMock(points)) return null;
        if (duration <= 0 || distance <= 0) return null;

        double avgSpeed = distance / duration; // m/s
        if (avgSpeed > _cfg.MaxSpeedMps)
            return $"Average speed {avgSpeed:F1} m/s exceeds the walking/running limit " +
                   $"of {_cfg.MaxSpeedMps:F0} m/s. Only walking and running count.";

        return null;
    }

    // Saved, but worth nothing: only a ride, or not a real phone's movement.
    private async Task<(string Code, string Reason)?> CheckFairPlayAsync(
        Activity activity, IReadOnlyList<ActivityPoint> points, bool onlyRide)
    {
        if (points.Count < 2 || IsPermittedMock(points)) return null;
        if (onlyRide)
            return ("fast", $"You moved at about {activity.DistanceMeters / Math.Max(1, activity.DurationSeconds) * 3.6:F0} km/h. Only walking and running can win land.");

        if (!_cfg.CheckFakeGps) return null;
        var json = (await _db.ActivityRawTracks.FindAsync(activity.Id))?.ReadingsJson;
        var readings = json != null
            ? JsonSerializer.Deserialize<List<double?[]>>(json) ?? []
            : points.Select(p => new double?[] { (p.RecordedAt - DateTime.UnixEpoch).TotalMilliseconds, p.Latitude, p.Longitude, p.Accuracy }).ToList();
        return FairPlay.LooksGenerated(readings)
            ? ("gps", "The location did not move the way a phone does on a walk. If you use an app that changes your location, turn it off.")
            : null;
    }

    // Nobody records two activities at once, so an overlapping recording is the
    // same outing submitted again. Very old recordings are refused as well.
    private async Task<string?> CheckRecordingTimeAsync(
        Activity activity, IReadOnlyList<ActivityPoint> points, DateTime now)
    {
        if (IsPermittedMock(points)) return null;

        var start = activity.StartTime;
        var end = points[^1].RecordedAt;
        if (start < now.AddDays(-_cfg.MaxActivityAgeDays))
            return $"This recording is more than {_cfg.MaxActivityAgeDays} days old and can no longer be counted.";

        bool overlaps = await _db.Activities.AnyAsync(a =>
            a.UserId == activity.UserId && a.Id != activity.Id &&
            a.Status == ActivityStatus.Completed &&
            a.StartTime < end && a.EndTime > start);
        return overlaps
            ? "This recording overlaps an activity you already saved, so it was not counted again."
            : null;
    }

    // Developer test walks drawn on the map (all points flagged mock).
    private bool IsPermittedMock(IReadOnlyList<ActivityPoint> points) =>
        _cfg.AllowMockActivities && points.All(p => p.IsMock);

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
            a.RouteLine?.Coordinates.Select(c => new[] { c.X, c.Y }).ToList(), isReplay,
            RouteBreaks: a.RouteBreaks, RejectCode: a.RejectCode);
}
