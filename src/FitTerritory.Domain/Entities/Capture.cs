namespace FitTerritory.Domain.Entities;

// A record of a base changing ownership (claim / capture / defend).
public class Capture
{
    public Guid Id { get; set; }
    public Guid TerritoryId { get; set; }

    // Null when the base is first created (no previous owner).
    public Guid? PreviousOwnerId { get; set; }
    public Guid NewOwnerId { get; set; }

    public Guid ActivityId { get; set; }

    // Overlap % of the challenger's loop against the existing base (Phase 3).
    public double OverlapPercentage { get; set; }

    // "Created" | "Captured" | "Defended".
    public string Action { get; set; } = default!;

    public DateTime CapturedAt { get; set; }

    public Territory? Territory { get; set; }
}
