namespace FitTerritory.Domain.Entities;

// UserId does not want to be friends with, or be asked by, BlockedUserId.
public class UserBlock
{
    public Guid UserId { get; set; }
    public Guid BlockedUserId { get; set; }
    public DateTime CreatedAt { get; set; }
}
