namespace FitTerritory.Application.Common;

// Tunable game/activity thresholds (bound from configuration).
public class ActivitySettings
{
    public double MinLoopDistanceMeters { get; set; } = 500;
    public int MinLoopDurationSeconds { get; set; } = 300;
    public double ClosureThresholdMeters { get; set; } = 80;
    public int ClosedRouteBonus { get; set; } = 50;
}
