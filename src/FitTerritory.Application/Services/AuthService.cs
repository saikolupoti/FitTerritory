using FitTerritory.Application.Dtos.Auth;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FitTerritory.Application.Services;

public class AuthService : IAuthService
{
    private readonly IAppDbContext _db;
    private readonly IJwtTokenGenerator _jwt;

    public AuthService(IAppDbContext db, IJwtTokenGenerator jwt)
    {
        _db = db;
        _jwt = jwt;
    }

    public async Task<AuthResponse> RegisterAsync(RegisterRequest request)
    {
        var email = request.Email.Trim().ToLowerInvariant();

        if (await _db.Users.AnyAsync(u => u.Email == email))
            throw new InvalidOperationException("Email is already registered.");

        var user = new User
        {
            Id = Guid.NewGuid(),
            Username = request.Username.Trim(),
            Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
            City = request.City,
            CreatedAt = DateTime.UtcNow
        };

        _db.Users.Add(user);
        await _db.SaveChangesAsync();

        return new AuthResponse(user.Id, _jwt.Generate(user), user.Username, user.TotalPoints);
    }

    public async Task<AuthResponse> LoginAsync(LoginRequest request)
    {
        var email = request.Email.Trim().ToLowerInvariant();

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email)
                   ?? throw new InvalidOperationException("Invalid email or password.");

        if (!BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
            throw new InvalidOperationException("Invalid email or password.");

        return new AuthResponse(user.Id, _jwt.Generate(user), user.Username, user.TotalPoints);
    }

    public async Task<ProfileResponse> GetProfileAsync(Guid userId)
    {
        var user = await _db.Users.FindAsync(userId)
                   ?? throw new InvalidOperationException("User not found.");

        return ToProfile(user);
    }

    public async Task<ProfileResponse> UpdateProfileAsync(Guid userId, UpdateProfileRequest request)
    {
        var user = await _db.Users.FindAsync(userId)
                   ?? throw new InvalidOperationException("User not found.");

        if (request.Username is not null)
        {
            var name = request.Username.Trim();
            if (name.Length < 2)
                throw new InvalidOperationException("Display name must be at least 2 characters.");
            if (name.Length > 40)
                throw new InvalidOperationException("Display name is too long (max 40).");
            user.Username = name;
        }

        if (request.City is not null)
        {
            var city = request.City.Trim();
            user.City = string.IsNullOrEmpty(city) ? null : city;
        }

        await _db.SaveChangesAsync();
        return ToProfile(user);
    }

    private static ProfileResponse ToProfile(User user) => new(
        user.Id, user.Username, user.Email, user.City,
        user.TotalPoints, user.StreakCount, user.LastActivityDate, user.CreatedAt);

    public async Task UpdateDeviceTokenAsync(Guid userId, string deviceToken)
    {
        var user = await _db.Users.FindAsync(userId)
                   ?? throw new InvalidOperationException("User not found.");

        user.DeviceToken = deviceToken;
        await _db.SaveChangesAsync();
    }
}
