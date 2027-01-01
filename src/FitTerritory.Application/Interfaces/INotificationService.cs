using FitTerritory.Application.Dtos.Notifications;

namespace FitTerritory.Application.Interfaces;

public interface INotificationService
{
    // Stage a notification in the caller's unit of work.
    void Notify(
        Guid userId,
        string type,
        string title,
        string body,
        Guid? territoryId = null);

    // Call only after committing the unit of work; push must not announce rolled-back captures.
    // They are delivered in the background, so nobody waits for them.
    void SendPendingPushes();

    Task<IReadOnlyList<NotificationDto>> GetMineAsync(Guid userId, bool unreadOnly = false);

    // Mark a single notification read; returns false if not found/not owned.
    Task<bool> MarkReadAsync(Guid userId, Guid notificationId);

    // Mark all of a user's notifications read; returns the count updated.
    Task<int> MarkAllReadAsync(Guid userId);
}
