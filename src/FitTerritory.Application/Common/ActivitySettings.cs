namespace FitTerritory.Application.Common;

// Tunable game/activity thresholds (bound from configuration).
public class ActivitySettings
{
    // Honored only when explicitly enabled on a Development server.
    public bool AllowMockActivities { get; set; } = false;

    public double MinLoopDistanceMeters { get; set; } = 500;
    public int MinLoopDurationSeconds { get; set; } = 300;
    public double ClosureThresholdMeters { get; set; } = 80;
    public int ClosedRouteBonus { get; set; } = 50;

    // Minimum distance (m) a walk must cover to claim any territory (open paths included).
    // The hidden area around the start and finish needs about this much anyway.
    public double MinClaimDistanceMeters { get; set; } = 200;

    // A walk that arrives later than this (for example kept on a phone without internet) earns
    // points for its distance but no land, so nobody can hold a walk back for the right moment.
    public double LandWithinHours { get; set; } = 24;

    // Max average speed (m/s) allowed for a real (non-mock) activity to count.
    // ~8 m/s ≈ 29 km/h: above a sprint, so it rejects cycling/driving.
    public double MaxSpeedMps { get; set; } = 8;

    // Anti-cheat vehicle detection. A human on foot (walk OR run) never sustains
    // more than the run ceiling; above it means a bike/car. We keep the foot part
    // of a route and trim any vehicle travel (e.g. the user forgot to stop the timer
    // and rode home). VehicleSpeedMps is the sustained ceiling; SpeedWindowSeconds
    // is the rolling window used so a single GPS spike or a short downhill sprint
    // is forgiven. 20 km/h: fast runners reach 15 to 18.
    public double VehicleSpeedMps { get; set; } = 20 / 3.6;
    public double SpeedWindowSeconds { get; set; } = 25;

    // With less walking or running than this left beside a ride, it was only a ride and earns nothing.
    public double MinFootMeters { get; set; } = 100;

    // After a ride, another walk or run counts too, but only at a pace that cannot be a slow part
    // of the same ride: 12 km/h, for at least a minute. The longest part always counts.
    public double ExtraFootMaxSpeedMps { get; set; } = 12 / 3.6;
    public double ExtraFootMinSeconds { get; set; } = 60;

    // Refuse recordings that only an app that fakes the location can make.
    public bool CheckFakeGps { get; set; } = true;

    // A fast stretch longer than this is a ride, even if the user walks afterwards.
    public double VehicleMinSeconds { get; set; } = 60;

    // Server-side GPS cleaning: drop readings whose reported accuracy is worse
    // than this (m), and drop teleport outliers implying speed above the jump
    // limit (m/s). Mock (Draw) points are never cleaned.
    public double MaxAccuracyMeters { get; set; } = 40;
    public double MaxJumpSpeedMps { get; set; } = 12;

    // GPS silence longer than this many seconds AND metres is a gap in the route: the
    // path between is unknown, so it is not drawn as a straight line or counted.
    public double RouteGapSeconds { get; set; } = 60;
    public double RouteGapMeters { get; set; } = 50;
    public int MaxRouteGaps { get; set; } = 200;

    // Upper bound on stored points per activity (a marathon needs ~15,000).
    public int MaxPointsPerActivity { get; set; } = 50_000;

    // Original phone readings kept per activity; larger recordings save without them.
    public int MaxRawReadings { get; set; } = 60_000;

    // Oldest recording that can still be saved, e.g. a recovered local draft.
    public int MaxActivityAgeDays { get; set; } = 30;
}
