using FitTerritory.Application.Dtos.Notifications;

namespace FitTerritory.Application.Interfaces;

public interface INotificationService
{
    // Persist a notification for a user and best-effort push it to their device.
    Task NotifyAsync(
        Guid userId,
        string type,
        string title,
        string body,
        Guid? territoryId = null);

    Task<IReadOnlyList<NotificationDto>> GetMineAsync(Guid userId, bool unreadOnly = false);

    // Mark a single notification read; returns false if not found/not owned.
    Task<bool> MarkReadAsync(Guid userId, Guid notificationId);

    // Mark all of a user's notifications read; returns the count updated.
    Task<int> MarkAllReadAsync(Guid userId);
}
