namespace FitTerritory.Domain.Entities;

// The one code that currently works for choosing a new password. Only a keyed hash is kept.
public class PasswordReset
{
    public Guid UserId { get; set; }
    public string CodeHash { get; set; } = default!;
    public DateTime ExpiresAt { get; set; }
    public int Attempts { get; set; }

    // Limits how many emails one account can be sent.
    public DateTime SentAt { get; set; }
    public int SentToday { get; set; }
}
