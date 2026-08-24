namespace FitTerritory.Application.Dtos.Auth;

public record ProfileResponse(
    Guid UserId,
    string Username,
    string? City,
    int TotalPoints,
    int StreakCount,
    DateOnly? LastActivityDate);
