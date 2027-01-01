namespace FitTerritory.Domain.Entities;

// The points one player earned in one week, and the small group they are ranked in.
public class WeeklyScore
{
    public Guid UserId { get; set; }

    // Monday of the player's own calendar week.
    public DateOnly WeekStart { get; set; }

    public int GroupNumber { get; set; }
    public int Points { get; set; }

    public User? User { get; set; }
}
