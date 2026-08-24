namespace FitTerritory.Application.Common;

// Tunable territory/base rules (bound from configuration).
public class TerritorySettings
{
    // Minimum enclosed area (m²) for a loop to count as a base.
    public double MinAreaSqMeters { get; set; } = 2000;

    // Bonus points for creating a new base.
    public int NewBaseBonus { get; set; } = 100;

    // Capture cooldown window in hours (used in Phase 3).
    public int CooldownHours { get; set; } = 1;

    // Starting defensive energy for a new/captured base (used in Phase 3).
    public int StartingEnergy { get; set; } = 10;

    // Minimum overlap (0..1) of an existing base for a rival loop to capture it.
    public double CaptureOverlapThreshold { get; set; } = 0.75;

    // Minimum overlap (0..1) of your own base for the loop to count as a defense
    // (refresh) rather than creating a brand-new base.
    public double DefendOverlapThreshold { get; set; } = 0.60;

    // Bonus points for capturing a rival's base.
    public int CaptureBonus { get; set; } = 150;

    // Bonus points for defending (re-running) your own base.
    public int DefendBonus { get; set; } = 40;

    // Energy added to a base each time it is captured or defended.
    public int EnergyPerCapture { get; set; } = 5;
}
