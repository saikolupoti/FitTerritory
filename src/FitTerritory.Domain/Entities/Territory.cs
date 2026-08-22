using NetTopologySuite.Geometries;

namespace FitTerritory.Domain.Entities;

public class Territory
{
    public Guid Id { get; set; }

    // Current owner of the base.
    public Guid OwnerUserId { get; set; }

    // The activity (loop) that most recently created/captured this base.
    public Guid SourceActivityId { get; set; }

    public string Name { get; set; } = default!;

    // The claimed area as a polygon (SRID 4326 / WGS84).
    public Polygon Polygon { get; set; } = default!;

    // Area of the polygon in square meters (computed via geography).
    public double AreaSqM { get; set; }

    public string? City { get; set; }

    // Distance band of the source loop, e.g. "0.5-2", "2-5", "5+".
    public string DistanceBand { get; set; } = default!;

    public DateTime CapturedAt { get; set; }

    // Capture protection window; a base cannot be captured again until this passes.
    public DateTime? CooldownUntil { get; set; }

    // Defensive strength used by capture rules (Phase 3).
    public int EnergyPoints { get; set; }

    // Number of times this base has changed hands.
    public int CaptureCount { get; set; }

    // Optimistic-concurrency token to make capture safe against races.
    public int Version { get; set; }

    public User? Owner { get; set; }
    public ICollection<Capture> Captures { get; set; } = new List<Capture>();
}
