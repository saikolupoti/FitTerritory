namespace FitTerritory.Application.Common;

// Tunable territory/base rules (bound from configuration).
public class TerritorySettings
{
    // Minimum enclosed area (m²) for a loop to count as a base.
    public double MinAreaSqMeters { get; set; } = 2000;

    // Circumradius (m) of each hex cell on the territory grid. ~40m ≈ 80m across,
    // ~4,150 m² per cell.
    public double HexRadiusMeters { get; set; } = 40;

    // Half-width (m) of the corridor traced around the exact walked path when a
    // base is shaped like the track (Strava-style). ~15m ≈ 30m wide ribbon.
    public double CorridorRadiusMeters { get; set; } = 15;

    // Radius (m) hidden from bases around where an activity starts and ends, usually
    // home (see PrivacyZones). 0 turns it off.
    public double HiddenRadiusMeters { get; set; } = 100;

    // One-time trim of bases older than that rule: "off", "preview" or "apply".
    public string TrimOldBases { get; set; } = "off";

    // A loop with more land inside than this (m²) is a giant loop: it wins the free land inside, but
    // other players keep their bases there, except for the strip that was walked. 2 km² is a round
    // loop of about 5 km. 0 turns it off.
    public double GiantLoopSqM { get; set; } = 2_000_000;

    // Days without a saved walk until land starts to fade (its owner is told), and until it is free.
    public int FadeAfterDays { get; set; } = 45;
    public int FreeAfterDays { get; set; } = 60;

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

    // Two walks over the same ground within this window co-own it (shared base).
    public int SharedWindowSeconds { get; set; } = 60;

    // Minimum overlapped area (m²) before a rival's base is affected at all.
    public double MinTransferAreaSqM { get; set; } = 300;

    // Minimum area (m²) a rival's base must retain to survive a partial capture;
    // below this it is fully captured.
    public double MinRemainAreaSqM { get; set; } = 300;
}
