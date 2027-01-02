using FitTerritory.Domain.Enums;
using NetTopologySuite.Geometries;

namespace FitTerritory.Domain.Entities;

public class Activity
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }

    public ActivityType ActivityType { get; set; }
    public DateTime StartTime { get; set; }
    public DateTime? EndTime { get; set; }

    public double DistanceMeters { get; set; }
    public int DurationSeconds { get; set; }

    public ActivityStatus Status { get; set; } = ActivityStatus.Recording;

    // The recorded GPS path as a geometry (SRID 4326 / WGS84).
    public LineString? RouteLine { get; set; }

    // Indexes in RouteLine where a new stretch begins after a GPS gap; null when none.
    public int[]? RouteBreaks { get; set; }

    public bool IsClosedRoute { get; set; }
    public string? RejectReason { get; set; }

    // "fast" or "gps": kept in the player's list, but it earned nothing (see FairPlay).
    public string? RejectCode { get; set; }
    public string? CompletionReceiptJson { get; set; }

    public User? User { get; set; }
    public ICollection<ActivityPoint> Points { get; set; } = new List<ActivityPoint>();
}
