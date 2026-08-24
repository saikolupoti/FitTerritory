namespace FitTerritory.Domain.Entities;

// An in-app notification for a user (e.g. "your base was captured").
// Stored so the app can show a history even if push delivery fails.
public class Notification
{
    public Guid Id { get; set; }

    // Recipient of the notification.
    public Guid UserId { get; set; }

    // "BaseCaptured" | "BaseDefended" | "BaseLost" etc.
    public string Type { get; set; } = default!;

    public string Title { get; set; } = default!;
    public string Body { get; set; } = default!;

    // Optional related base, for deep-linking in the app.
    public Guid? TerritoryId { get; set; }

    public bool IsRead { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public User? User { get; set; }
}
