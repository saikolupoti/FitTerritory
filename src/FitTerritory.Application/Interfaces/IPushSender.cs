namespace FitTerritory.Application.Interfaces;

// Abstraction over a push provider (e.g. Firebase Cloud Messaging).
// Kept separate so the MVP can run with a no-op/logging sender for free,
// and a real FCM sender can be swapped in without touching game logic.
public interface IPushSender
{
    // Best-effort delivery: implementations should never throw; a failed push
    // must not break the capture flow (the notification is already persisted).
    Task SendAsync(string deviceToken, string title, string body, IReadOnlyDictionary<string, string>? data = null);
}
