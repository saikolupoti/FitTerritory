using System.Net.Mail;
using System.Text;
using FitTerritory.Application.Common;
using FitTerritory.Application.Dtos.Auth;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace FitTerritory.Application.Services;

public class AuthService : IAuthService
{
    private readonly IAppDbContext _db;
    private readonly IJwtTokenGenerator _jwt;
    private readonly TerritorySettings _land;

    public AuthService(IAppDbContext db, IJwtTokenGenerator jwt, IOptions<TerritorySettings> land)
    {
        _land = land.Value;
        _db = db;
        _jwt = jwt;
    }

    public async Task<AuthResponse> RegisterAsync(RegisterRequest request)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var username = CleanUsername(request.Username);
        var city = CleanCity(request.City);
        if (email.Length > 200 || !MailAddress.TryCreate(email, out var parsed) || parsed.Address != email)
            throw new AppException("Enter a valid email address.");
        ValidatePassword(request.Password);

        if (await _db.Users.AnyAsync(u => u.Email == email))
            throw new AppException("Email is already registered.");

        var user = new User
        {
            Id = Guid.NewGuid(),
            Username = username,
            Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
            City = city,
            CreatedAt = DateTime.UtcNow
        };

        _db.Users.Add(user);
        try
        {
            await _db.SaveChangesAsync();
        }
        catch (DbUpdateException) when (_db.Users.Any(u => u.Email == email))
        {
            // Two sign-ups raced; the unique index let only one through.
            throw new AppException("Email is already registered.");
        }

        return new AuthResponse(user.Id, _jwt.Generate(user), user.Username, user.TotalPoints);
    }

    public async Task<AuthResponse> LoginAsync(LoginRequest request)
    {
        var email = request.Email.Trim().ToLowerInvariant();

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email)
                   ?? throw new AppException("Invalid email or password.");

        if (!BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
            throw new AppException("Invalid email or password.");

        return new AuthResponse(user.Id, _jwt.Generate(user), user.Username, user.TotalPoints);
    }

    public async Task<ProfileResponse> GetProfileAsync(Guid userId, int utcOffsetMinutes = 0)
    {
        LocalDay.ValidateOffset(utcOffsetMinutes);
        var user = await _db.Users.FindAsync(userId)
                   ?? throw new AppException("User not found.");

        return ToProfile(user, utcOffsetMinutes);
    }

    public async Task<ProfileResponse> UpdateProfileAsync(Guid userId, UpdateProfileRequest request)
    {
        var user = await _db.Users.FindAsync(userId)
                   ?? throw new AppException("User not found.");

        if (request.Username is not null)
        {
            // A name from before the rude-word check may stay until it is changed.
            if (request.Username.Trim() != user.Username) user.Username = CleanUsername(request.Username);
        }

        if (request.City is not null)
            user.City = CleanCity(request.City);

        await _db.SaveChangesAsync();
        return ToProfile(user);
    }

    private static string CleanUsername(string value)
    {
        var name = value.Trim();
        if (name.Length < 2)
            throw new AppException("Display name must be at least 2 characters.");
        if (name.Length > 40)
            throw new AppException("Display name is too long (max 40).");
        NameFilter.Check(name);
        return name;
    }

    private static string? CleanCity(string? value)
    {
        var city = value?.Trim();
        if (city?.Length > 100)
            throw new AppException("City is too long (max 100).");
        return string.IsNullOrEmpty(city) ? null : city;
    }

    internal static void ValidatePassword(string password)
    {
        if (password.Length < 8)
            throw new AppException("Password must be at least 8 characters.");
        // BCrypt ignores everything after 72 bytes.
        if (Encoding.UTF8.GetByteCount(password) > 72)
            throw new AppException("Password is too long (max 72 bytes).");
    }

    private ProfileResponse ToProfile(User user, int utcOffsetMinutes = 0)
    {
        var streak = Levels.StreakOf(user, LocalDay.Of(DateTime.UtcNow, utcOffsetMinutes));
        return new(user.Id, user.Username, user.Email, user.City, user.TotalPoints,
            streak.Count, user.LastActivityDate, user.CreatedAt, streak, Levels.Of(user.TotalPoints),
            user.LandFadingSince?.AddDays(_land.FreeAfterDays - _land.FadeAfterDays));
    }

    public async Task UpdateDeviceTokenAsync(Guid userId, string deviceToken)
    {
        var user = await _db.Users.FindAsync(userId)
                   ?? throw new AppException("User not found.");

        user.DeviceToken = deviceToken;
        await _db.SaveChangesAsync();
    }
}
