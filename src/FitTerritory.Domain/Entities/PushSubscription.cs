namespace FitTerritory.Domain.Entities;

// One browser on one device that agreed to receive notifications.
public class PushSubscription
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Endpoint { get; set; } = default!;
    public string P256dh { get; set; } = default!;
    public string Auth { get; set; } = default!;
    public DateTime CreatedAt { get; set; }

    public User? User { get; set; }
}
