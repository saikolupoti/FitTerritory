namespace FitTerritory.Application.Common;

// Tunable game/activity thresholds (bound from configuration).
public class ActivitySettings
{
    public double MinLoopDistanceMeters { get; set; } = 500;
    public int MinLoopDurationSeconds { get; set; } = 300;
    public double ClosureThresholdMeters { get; set; } = 80;
    public int ClosedRouteBonus { get; set; } = 50;

    // Minimum distance (m) a walk must cover to claim any territory (open paths included).
    public double MinClaimDistanceMeters { get; set; } = 300;

    // Max average speed (m/s) allowed for a real (non-mock) activity to count.
    // ~8 m/s ≈ 29 km/h: above a sprint, so it rejects cycling/driving.
    public double MaxSpeedMps { get; set; } = 8;

    // Server-side GPS cleaning: drop readings whose reported accuracy is worse
    // than this (m), and drop teleport outliers implying speed above the jump
    // limit (m/s). Mock (Draw) points are never cleaned.
    public double MaxAccuracyMeters { get; set; } = 40;
    public double MaxJumpSpeedMps { get; set; } = 12;
}
