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
}
