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
    LevelInfo Level);
