using FitTerritory.Application.Dtos.Auth;

namespace FitTerritory.Application.Interfaces;

public interface IAuthService
{
    Task<AuthResponse> RegisterAsync(RegisterRequest request);
    Task<AuthResponse> LoginAsync(LoginRequest request);
    Task<ProfileResponse> GetProfileAsync(Guid userId, int utcOffsetMinutes = 0);
    Task<ProfileResponse> UpdateProfileAsync(Guid userId, UpdateProfileRequest request);
    Task UpdateDeviceTokenAsync(Guid userId, string deviceToken);
}
