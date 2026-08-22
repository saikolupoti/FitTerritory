namespace FitTerritory.Application.Dtos.Auth;

public record AuthResponse(Guid UserId, string Token, string Username, int TotalPoints);

public record DeviceTokenRequest(string DeviceToken);
