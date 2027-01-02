using System.Text.Json;
using FitTerritory.Application.Common;
using FitTerritory.Application.Dtos.Push;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FitTerritory.Application.Services;

// Notifications on the phone: who gets them, what they chose, and when it is too much.
public class PushService
{
    public const int MaxPerDay = 3;
    private const int MaxDevices = 10;
    private const int QuietFrom = 22, QuietUntil = 7, RemindFrom = 18, RemindUntil = 21;

    // Push services ask for a way to reach the sender; the app's public address is enough.
    private const string Contact = "https://fitterritory.onrender.com";

    private readonly IAppDbContext _db;
    private readonly WebPushClient _client;

    public PushService(IAppDbContext db, WebPushClient client)
    {
        _db = db;
        _client = client;
    }

    public async Task<PushInfo> GetAsync(Guid userId)
    {
        var s = await _db.PushSettings.AsNoTracking().FirstOrDefaultAsync(x => x.UserId == userId) ?? new PushSettings();
        return new PushInfo((await KeyAsync()).PublicKey, new PushChoices(s.Land, s.Friends, s.Streak, s.QuietHours));
    }

    public async Task SaveAsync(Guid userId, PushChoices choices)
    {
        var s = await SettingsAsync(userId);
        (s.Land, s.Friends, s.Streak, s.QuietHours) = (choices.Land, choices.Friends, choices.Streak, choices.QuietHours);
        await SaveOnceAsync();
    }

    public async Task SubscribeAsync(Guid userId, SubscribeRequest request)
    {
        LocalDay.ValidateOffset(request.UtcOffsetMinutes);
        try
        {
            if (request.Endpoint.Length > 1000 || !WebPushClient.IsKnown(request.Endpoint)) throw new FormatException();
            WebPushCrypto.CheckBrowserKeys(request.P256dh, request.Auth);
        }
        catch (Exception)
        {
            throw new AppException("This browser's notifications are not supported.");
        }

        (await SettingsAsync(userId)).UtcOffsetMinutes = request.UtcOffsetMinutes;
        // One browser belongs to whoever is signed in there now.
        var device = await _db.PushSubscriptions.FirstOrDefaultAsync(s => s.Endpoint == request.Endpoint);
        if (device == null)
        {
            var old = await _db.PushSubscriptions.Where(s => s.UserId == userId)
                .OrderByDescending(s => s.CreatedAt).Skip(MaxDevices - 1).ToListAsync();
            _db.PushSubscriptions.RemoveRange(old);
            _db.PushSubscriptions.Add(device = new PushSubscription
                { Id = Guid.NewGuid(), Endpoint = request.Endpoint, CreatedAt = DateTime.UtcNow });
        }
        (device.UserId, device.P256dh, device.Auth) = (userId, request.P256dh, request.Auth);
        await SaveOnceAsync();
    }

    public async Task UnsubscribeAsync(Guid userId, string endpoint) =>
        await _db.PushSubscriptions.Where(s => s.UserId == userId && s.Endpoint == endpoint).ExecuteDeleteAsync();

    public async Task<bool> DeliverAsync(PushMessage message, DateTime now, CancellationToken ct = default)
    {
        var devices = await _db.PushSubscriptions.Where(s => s.UserId == message.UserId).ToListAsync(ct);
        if (devices.Count == 0) return false;
        var s = await SettingsAsync(message.UserId);
        bool wanted = message.Kind switch { PushKind.Land => s.Land, PushKind.Friends => s.Friends, _ => s.Streak };
        var local = now.AddMinutes(s.UtcOffsetMinutes);
        var today = DateOnly.FromDateTime(local);
        bool night = local.Hour is >= QuietFrom or < QuietUntil;
        if (!wanted || (night && s.QuietHours)) return false;
        if (s.SentOn != today) (s.SentOn, s.SentCount) = (today, 0);
        if (s.SentCount >= MaxPerDay) return false;

        var text = JsonSerializer.SerializeToUtf8Bytes(new { title = message.Title, body = message.Body, url = message.Url });
        var key = await KeyAsync();
        var keep = message.Kind == PushKind.Streak ? TimeSpan.FromHours(3) : TimeSpan.FromDays(1);
        bool sent = false;
        foreach (var device in devices)
        {
            try
            {
                var result = await _client.SendAsync(device, text, key, Contact, keep, ct);
                sent |= result.Sent;
                if (result.Gone) _db.PushSubscriptions.Remove(device);
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
            {
                // One unreachable push service must not stop the person's other devices.
            }
        }
        if (sent) s.SentCount++;
        await _db.SaveChangesAsync(ct);
        return sent;
    }

    // Players whose streak ends tonight unless they walk. Marks them, so each is reminded once a day.
    public async Task<IReadOnlyList<PushMessage>> TakeStreakRemindersAsync(DateTime now, CancellationToken ct = default)
    {
        var recent = DateOnly.FromDateTime(now).AddDays(-4);
        var rows = await _db.PushSettings.Include(s => s.User)
            .Where(s => s.Streak && s.User!.StreakCount >= 2 && s.User.LastActivityDate >= recent
                && _db.PushSubscriptions.Any(p => p.UserId == s.UserId)).ToListAsync(ct);
        var messages = new List<PushMessage>();
        foreach (var s in rows)
        {
            var local = now.AddMinutes(s.UtcOffsetMinutes);
            var today = DateOnly.FromDateTime(local);
            var user = s.User!;
            if (local.Hour is < RemindFrom or >= RemindUntil || s.StreakRemindedOn == today || user.LastActivityDate >= today) continue;
            int Shown(DateOnly day) => LocalDay.Current(user.StreakCount, user.LastActivityDate, user.LastRestDay, day);
            if (Shown(today) == 0 || Shown(today.AddDays(1)) > 0) continue; // over already, or a rest day covers today
            s.StreakRemindedOn = today;
            messages.Add(new PushMessage(s.UserId, PushKind.Streak, $"Keep your {user.StreakCount}-day streak",
                $"Walk {LocalDay.StreakMeters:0} m today and it goes on.", "/"));
        }
        await _db.SaveChangesAsync(ct);
        return messages;
    }

    private async Task<PushSettings> SettingsAsync(Guid userId)
    {
        var s = await _db.PushSettings.FirstOrDefaultAsync(x => x.UserId == userId);
        if (s == null) _db.PushSettings.Add(s = new PushSettings { UserId = userId });
        return s;
    }

    private async Task SaveOnceAsync()
    {
        try { await _db.SaveChangesAsync(); }
        catch (DbUpdateException) { throw new AppException("That was saved twice at the same moment. Please try again."); }
    }

    private async Task<PushKey> KeyAsync()
    {
        var key = await _db.PushKeys.AsNoTracking().FirstOrDefaultAsync();
        if (key != null) return key;
        var (publicKey, privateKey) = WebPushCrypto.NewKeys();
        await _db.AddPushKeyAsync(new PushKey { Id = 1, PublicKey = publicKey, PrivateKey = privateKey });
        return await _db.PushKeys.AsNoTracking().FirstAsync();
    }
}
