namespace FitTerritory.Domain.Entities;

// What a player wants to be told about, and what was sent today.
public class PushSettings
{
    public Guid UserId { get; set; }
    public bool Land { get; set; } = true;
    public bool Friends { get; set; } = true;
    public bool Streak { get; set; } = true;
    public bool QuietHours { get; set; } = true;
    public int UtcOffsetMinutes { get; set; }

    public DateOnly? SentOn { get; set; }
    public int SentCount { get; set; }
    public DateOnly? StreakRemindedOn { get; set; }

    public User? User { get; set; }
}
