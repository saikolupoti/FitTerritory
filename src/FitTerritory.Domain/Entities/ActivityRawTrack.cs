namespace FitTerritory.Domain.Entities;

// Untouched phone GPS readings, kept so routes can be cleaned again when the filter
// improves. Never used for points, distance or territory.
public class ActivityRawTrack
{
    public Guid ActivityId { get; set; }

    // [[unixMs, lat, lng, accuracyMeters, speedMps or null], ...]
    public string ReadingsJson { get; set; } = "[]";

    public Activity? Activity { get; set; }
}
