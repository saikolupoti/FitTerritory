namespace FitTerritory.Application.Dtos.Friends;

// TakenFrom: how often I took land from them. LostTo: how often they took mine.
public record FriendEntry(
    Guid UserId, string Username, string? City, int Level, int Bases, int WeekPoints,
    int TakenFrom, int LostTo, DateTime? LastLostAt, string? LastLostName, Guid? LastLostBaseId, DateTime Since);

public record FriendRequestEntry(Guid UserId, string Username, string? City);

public record FriendsResponse(
    int MyBases, int MyWeekPoints,
    IReadOnlyList<FriendEntry> Friends,
    IReadOnlyList<FriendRequestEntry> Incoming,
    IReadOnlyList<FriendRequestEntry> Sent,
    IReadOnlyList<FriendRequestEntry> Blocked);

// Only ids, for colouring land on the maps.
public record FriendIds(IReadOnlyList<Guid> Friends, IReadOnlyList<Guid> Incoming, IReadOnlyList<Guid> Sent);

// State: "friends" | "sent".
public record FriendResult(string State, Guid UserId, string Username);

public record InviteCode(string Code);
public record InviteInfo(string Username);
public record JoinRequest(string Code);
