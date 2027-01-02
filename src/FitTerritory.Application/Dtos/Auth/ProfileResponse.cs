using FitTerritory.Application.Dtos.Progress;

namespace FitTerritory.Application.Dtos.Auth;

public record ProfileResponse(
    Guid UserId,
    string Username,
    string Email,
    string? City,
    int TotalPoints,
    int StreakCount,
    DateOnly? LastActivityDate,
    DateTime CreatedAt,
    StreakInfo Streak,
    LevelInfo Level,
    // When all land becomes free unless the player walks; null while it is safe.
    DateTime? LandFreeOn = null);
