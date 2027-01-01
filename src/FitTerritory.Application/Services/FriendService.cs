using System.Security.Cryptography;
using FitTerritory.Application.Common;
using FitTerritory.Application.Dtos.Friends;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FitTerritory.Application.Services;

public class FriendService : IFriendService
{
    private const int MaxFriends = 200; // requests included

    private readonly IAppDbContext _db;
    private readonly INotificationService _notifications;

    public FriendService(IAppDbContext db, INotificationService notifications)
    {
        _db = db;
        _notifications = notifications;
    }

    public async Task<FriendsResponse> GetAsync(Guid userId, int utcOffsetMinutes)
    {
        LocalDay.ValidateOffset(utcOffsetMinutes);
        var week = LocalDay.WeekOf(LocalDay.Of(DateTime.UtcNow, utcOffsetMinutes));

        var rows = await (
            from f in _db.Friendships.AsNoTracking()
            where f.LowId == userId || f.HighId == userId
            join u in _db.Users on (f.LowId == userId ? f.HighId : f.LowId) equals u.Id
            select new
            {
                f.RequestedById, f.AcceptedAt, f.DeclinedAt, u.Id, u.Username, u.City, u.TotalPoints,
                Bases = _db.Territories.Count(t => t.OwnerUserId == u.Id),
                Week = _db.WeeklyScores.Where(s => s.UserId == u.Id && s.WeekStart == week).Sum(s => s.Points),
                Taken = _db.RivalScores.Where(r => r.WinnerId == userId && r.LoserId == u.Id).Sum(r => r.Count),
                Lost = _db.RivalScores.Where(r => r.WinnerId == u.Id && r.LoserId == userId)
                    .Select(r => new { r.Count, r.LastAt, r.LastBaseName, r.LastTerritoryId }).FirstOrDefault()
            }).ToListAsync();

        var me = await _db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => new
        {
            Bases = _db.Territories.Count(t => t.OwnerUserId == userId),
            Week = _db.WeeklyScores.Where(s => s.UserId == userId && s.WeekStart == week).Sum(s => s.Points)
        }).FirstAsync();

        var blocked = await (from b in _db.UserBlocks.AsNoTracking()
                             where b.UserId == userId
                             join u in _db.Users on b.BlockedUserId equals u.Id
                             orderby u.Username
                             select new FriendRequestEntry(u.Id, u.Username, null)).ToListAsync();

        var open = rows.Where(r => r.AcceptedAt == null).OrderBy(r => r.Username).ToList();
        return new FriendsResponse(me.Bases, me.Week,
            rows.Where(r => r.AcceptedAt != null)
                .OrderByDescending(r => r.Week).ThenBy(r => r.Username, StringComparer.OrdinalIgnoreCase)
                .Select(r => new FriendEntry(r.Id, r.Username, r.City, Levels.Of(r.TotalPoints).Number, r.Bases, r.Week,
                    r.Taken, r.Lost?.Count ?? 0, r.Lost?.LastAt, r.Lost?.LastBaseName, r.Lost?.LastTerritoryId, r.AcceptedAt!.Value)).ToList(),
            open.Where(r => r.RequestedById != userId && r.DeclinedAt == null)
                .Select(r => new FriendRequestEntry(r.Id, r.Username, r.City)).ToList(),
            open.Where(r => r.RequestedById == userId)
                .Select(r => new FriendRequestEntry(r.Id, r.Username, r.City)).ToList(),
            blocked);
    }

    public async Task<FriendIds> GetIdsAsync(Guid userId)
    {
        var rows = await _db.Friendships.AsNoTracking()
            .Where(f => f.LowId == userId || f.HighId == userId)
            .Select(f => new { Other = f.LowId == userId ? f.HighId : f.LowId, f.RequestedById, f.AcceptedAt, f.DeclinedAt })
            .ToListAsync();
        return new FriendIds(
            rows.Where(r => r.AcceptedAt != null).Select(r => r.Other).ToList(),
            rows.Where(r => r.AcceptedAt == null && r.DeclinedAt == null && r.RequestedById != userId).Select(r => r.Other).ToList(),
            rows.Where(r => r.AcceptedAt == null && r.RequestedById == userId).Select(r => r.Other).ToList());
    }

    public async Task<FriendResult> AddAsync(Guid userId, Guid otherId)
    {
        var other = await _db.Users.AsNoTracking().Where(u => u.Id == otherId)
            .Select(u => new { u.Id, u.Username }).FirstOrDefaultAsync()
            ?? throw new AppException("This player was not found.");
        return await ConnectAsync(userId, other.Id, other.Username, invited: false);
    }

    public async Task<FriendResult> JoinAsync(Guid userId, string code)
    {
        var host = await HostAsync(code) ?? throw new AppException("This invite link does not work any more.");
        return await ConnectAsync(userId, host.Id, host.Username, invited: true);
    }

    private async Task<FriendResult> ConnectAsync(Guid userId, Guid otherId, string otherName, bool invited)
    {
        if (userId == otherId)
            throw new AppException(invited ? "This is your own invite link. Send it to a friend." : "You can't add yourself.");

        await using var transaction = await _db.BeginTransactionAsync();
        var (low, high) = Pair(userId, otherId);
        await _db.LockPairAsync(low, high);

        var blocks = await _db.UserBlocks.Where(b =>
            (b.UserId == userId && b.BlockedUserId == otherId) || (b.UserId == otherId && b.BlockedUserId == userId)).ToListAsync();
        if (blocks.Any(b => b.UserId == userId)) throw new AppException($"You blocked {otherName}. Unblock them first.");
        if (blocks.Count > 0) throw new AppException("This player can't be added.");

        var row = await _db.Friendships.FirstOrDefaultAsync(f => f.LowId == low && f.HighId == high);
        if (row?.AcceptedAt != null) return new FriendResult("friends", otherId, otherName);
        bool accepts = invited || (row != null && row.RequestedById == otherId);
        if (row != null && !accepts) return new FriendResult("sent", otherId, otherName);

        foreach (var (id, text) in new[] { (userId, "You have"), (otherId, "This player has") })
            if (await _db.Friendships.CountAsync(f => (f.LowId == id || f.HighId == id) && f.DeclinedAt == null) >= MaxFriends)
                throw new AppException($"{text} reached the limit of {MaxFriends} friends.");

        var now = DateTime.UtcNow;
        if (row == null)
            _db.Friendships.Add(row = new Friendship { LowId = low, HighId = high, RequestedById = userId, CreatedAt = now });
        var name = await _db.Users.Where(u => u.Id == userId).Select(u => u.Username).FirstAsync();
        if (accepts)
        {
            row.AcceptedAt = now;
            row.DeclinedAt = null;
            if (invited)
                _notifications.Notify(otherId, "FriendJoined", $"You and {name} are friends!", $"{name} joined with your link. See who wins this week.");
            else
                _notifications.Notify(otherId, "FriendAccepted", $"You and {name} are friends!", "See who wins this week.");
        }
        else _notifications.Notify(otherId, "FriendRequest", $"{name} wants to be friends", "Accept to see each other's land in gold.");

        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        _notifications.SendPendingPushes();
        return new FriendResult(accepts ? "friends" : "sent", otherId, otherName);
    }

    public async Task RemoveAsync(Guid userId, Guid otherId)
    {
        await using var transaction = await _db.BeginTransactionAsync();
        var (low, high) = Pair(userId, otherId);
        await _db.LockPairAsync(low, high);
        var row = await _db.Friendships.FirstOrDefaultAsync(f => f.LowId == low && f.HighId == high);
        if (row?.AcceptedAt != null) _db.Friendships.Remove(row);
        else if (row != null && row.RequestedById == otherId) row.DeclinedAt ??= DateTime.UtcNow;
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
    }

    public async Task BlockAsync(Guid userId, Guid otherId)
    {
        if (userId == otherId || !await _db.Users.AnyAsync(u => u.Id == otherId))
            throw new AppException("This player was not found.");
        await using var transaction = await _db.BeginTransactionAsync();
        var (low, high) = Pair(userId, otherId);
        await _db.LockPairAsync(low, high);
        var row = await _db.Friendships.FirstOrDefaultAsync(f => f.LowId == low && f.HighId == high);
        if (row != null) _db.Friendships.Remove(row);
        if (!await _db.UserBlocks.AnyAsync(b => b.UserId == userId && b.BlockedUserId == otherId))
            _db.UserBlocks.Add(new UserBlock { UserId = userId, BlockedUserId = otherId, CreatedAt = DateTime.UtcNow });
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
    }

    public async Task UnblockAsync(Guid userId, Guid otherId) =>
        await _db.UserBlocks.Where(b => b.UserId == userId && b.BlockedUserId == otherId).ExecuteDeleteAsync();

    public async Task<InviteCode> GetInviteAsync(Guid userId, bool renew = false)
    {
        // One statement, so two screens asking at once end up with the same link.
        var code = RandomNumberGenerator.GetString("abcdefghjkmnpqrstuvwxyz23456789", 10);
        await _db.Users.Where(u => u.Id == userId && (renew || u.InviteCode == null))
            .ExecuteUpdateAsync(set => set.SetProperty(u => u.InviteCode, code));
        return new InviteCode(await _db.Users.Where(u => u.Id == userId).Select(u => u.InviteCode!).FirstAsync());
    }

    public async Task<InviteInfo?> FindInviteAsync(string code) =>
        await HostAsync(code) is { } host ? new InviteInfo(host.Username) : null;

    private async Task<(Guid Id, string Username)?> HostAsync(string? code)
    {
        code = code?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(code) || code.Length > 20) return null;
        var host = await _db.Users.AsNoTracking().Where(u => u.InviteCode == code)
            .Select(u => new { u.Id, u.Username }).FirstOrDefaultAsync();
        return host == null ? null : (host.Id, host.Username);
    }

    private static (Guid Low, Guid High) Pair(Guid a, Guid b) => a.CompareTo(b) < 0 ? (a, b) : (b, a);
}
