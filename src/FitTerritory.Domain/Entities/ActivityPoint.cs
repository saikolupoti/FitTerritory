namespace FitTerritory.Domain.Entities;

public class ActivityPoint
{
    public long Id { get; set; }
    public Guid ActivityId { get; set; }

    public double Latitude { get; set; }
    public double Longitude { get; set; }
    public double Accuracy { get; set; }
    public double Speed { get; set; }
    public DateTime RecordedAt { get; set; }

    // True when the OS reports a mock/fake location (anti-cheat signal).
    public bool IsMock { get; set; }

    public Activity? Activity { get; set; }
}
