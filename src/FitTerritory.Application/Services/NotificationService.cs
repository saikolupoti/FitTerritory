using FitTerritory.Application.Dtos.Notifications;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FitTerritory.Application.Services;

public class NotificationService : INotificationService
{
    private readonly IAppDbContext _db;
    private readonly PushQueue _push;
    private readonly List<PushMessage> _pendingPushes = new();

    public NotificationService(IAppDbContext db, PushQueue push)
    {
        _db = db;
        _push = push;
    }

    public void Notify(
        Guid userId, string type, string title, string body, Guid? territoryId = null)
    {
        var notification = new Notification
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Type = type,
            Title = title,
            Body = body,
            TerritoryId = territoryId,
            IsRead = false,
            CreatedAt = DateTime.UtcNow
        };
        _db.Notifications.Add(notification);
        // Saved by the caller's SaveChangesAsync (same unit of work as the capture).

        bool friends = type.StartsWith("Friend", StringComparison.Ordinal);
        _pendingPushes.Add(new PushMessage(userId, friends ? PushKind.Friends : PushKind.Land, title, body,
            friends ? "/leaderboard" : territoryId is { } id ? $"/map?base={id}" : "/alerts"));
    }

    public void SendPendingPushes()
    {
        foreach (var message in _pendingPushes) _push.Add(message);
        _pendingPushes.Clear();
    }

    public async Task<IReadOnlyList<NotificationDto>> GetMineAsync(Guid userId, bool unreadOnly = false)
    {
        var query = _db.Notifications.Where(n => n.UserId == userId);
        if (unreadOnly) query = query.Where(n => !n.IsRead);

        return await query
            .OrderByDescending(n => n.CreatedAt)
            .Take(100)
            .Select(n => new NotificationDto(
                n.Id, n.Type, n.Title, n.Body, n.TerritoryId, n.IsRead, n.CreatedAt))
            .ToListAsync();
    }

    public async Task<bool> MarkReadAsync(Guid userId, Guid notificationId)
    {
        var n = await _db.Notifications
            .FirstOrDefaultAsync(x => x.Id == notificationId && x.UserId == userId);
        if (n == null) return false;

        if (!n.IsRead)
        {
            n.IsRead = true;
            await _db.SaveChangesAsync();
        }
        return true;
    }

    public async Task<int> MarkAllReadAsync(Guid userId)
    {
        var unread = await _db.Notifications
            .Where(n => n.UserId == userId && !n.IsRead)
            .ToListAsync();

        foreach (var n in unread) n.IsRead = true;
        if (unread.Count > 0) await _db.SaveChangesAsync();
        return unread.Count;
    }
}
