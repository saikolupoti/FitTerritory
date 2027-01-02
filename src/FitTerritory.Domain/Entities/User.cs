using FitTerritory.Domain.Enums;

namespace FitTerritory.Domain.Entities;

public class User
{
    public Guid Id { get; set; }
    public string Username { get; set; } = default!;
    public string Email { get; set; } = default!;
    public string PasswordHash { get; set; } = default!;

    // Sign-ins from before the latest password change carry an older number and stop working.
    public int TokenVersion { get; set; }

    public string? City { get; set; }

    // FCM device token for push notifications
    public string? DeviceToken { get; set; }

    // The end of this player's invite link; null until they first ask for one.
    public string? InviteCode { get; set; }

    public int TotalPoints { get; set; }
    public int StreakCount { get; set; }
    public DateOnly? LastActivityDate { get; set; }
    // The latest missed day that a rest day covered.
    public DateOnly? LastRestDay { get; set; }
    public int BestStreak { get; set; }

    // When this player was told that their land fades, because they had not walked for a long time.
    // The next saved walk clears it; without one the land becomes free (see LandFade).
    public DateTime? LandFadingSince { get; set; }

    public PrivacyLevel PrivacyLevel { get; set; } = PrivacyLevel.Public;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public ICollection<Activity> Activities { get; set; } = new List<Activity>();
}
