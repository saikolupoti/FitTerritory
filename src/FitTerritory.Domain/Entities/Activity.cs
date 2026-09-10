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

    public bool IsClosedRoute { get; set; }
    public string? RejectReason { get; set; }
    public string? CompletionReceiptJson { get; set; }

    public User? User { get; set; }
    public ICollection<ActivityPoint> Points { get; set; } = new List<ActivityPoint>();
}
