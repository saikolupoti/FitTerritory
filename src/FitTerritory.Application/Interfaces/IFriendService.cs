using FitTerritory.Application.Dtos.Friends;

namespace FitTerritory.Application.Interfaces;

public interface IFriendService
{
    Task<FriendsResponse> GetAsync(Guid userId, int utcOffsetMinutes);
    Task<FriendIds> GetIdsAsync(Guid userId);

    // Ask a player, or accept when they already asked.
    Task<FriendResult> AddAsync(Guid userId, Guid otherId);

    // End a friendship or decline a request.
    Task RemoveAsync(Guid userId, Guid otherId);
    Task BlockAsync(Guid userId, Guid otherId);
    Task UnblockAsync(Guid userId, Guid otherId);

    Task<InviteCode> GetInviteAsync(Guid userId, bool renew = false);

    // The player behind a link, or null. Shown to people without an account.
    Task<InviteInfo?> FindInviteAsync(string code);

    // Sharing a link is the invitation, so this makes both friends at once.
    Task<FriendResult> JoinAsync(Guid userId, string code);
}
