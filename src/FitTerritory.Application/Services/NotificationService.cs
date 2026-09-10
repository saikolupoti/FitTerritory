using FitTerritory.Application.Dtos.Notifications;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FitTerritory.Application.Services;

public class NotificationService : INotificationService
{
    private readonly IAppDbContext _db;
    private readonly IPushSender _push;
    private readonly List<(string DeviceToken, string Title, string Body,
        IReadOnlyDictionary<string, string> Data)> _pendingPushes = new();

    public NotificationService(IAppDbContext db, IPushSender push)
    {
        _db = db;
        _push = push;
    }

    public async Task NotifyAsync(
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

        // Queue device delivery until the caller commits the capture transaction.
        var deviceToken = await _db.Users
            .Where(u => u.Id == userId)
            .Select(u => u.DeviceToken)
            .FirstOrDefaultAsync();

        if (!string.IsNullOrWhiteSpace(deviceToken))
        {
            var data = new Dictionary<string, string> { ["type"] = type };
            if (territoryId is { } tid) data["territoryId"] = tid.ToString();
            _pendingPushes.Add((deviceToken, title, body, data));
        }
    }

    public async Task SendPendingPushesAsync()
    {
        var pending = _pendingPushes.ToArray();
        _pendingPushes.Clear();
        foreach (var push in pending)
            await _push.SendAsync(push.DeviceToken, push.Title, push.Body, push.Data);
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
