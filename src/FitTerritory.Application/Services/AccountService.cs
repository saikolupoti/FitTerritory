using System.Security.Cryptography;
using System.Text;
using FitTerritory.Application.Common;
using FitTerritory.Application.Dtos.Auth;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using FitTerritory.Domain.Enums;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace FitTerritory.Application.Services;

public class AccountService : IAccountService
{
    private const int CodeMinutes = 10, MaxAttempts = 5, MaxCodesPerDay = 5;
    private static readonly TimeSpan BetweenCodes = TimeSpan.FromSeconds(55); // the app waits 60

    private readonly IAppDbContext _db;
    private readonly IJwtTokenGenerator _jwt;
    private readonly SessionGuard _sessions;
    private readonly MailQueue _mail;
    private readonly EmailSettings _email;
    private readonly byte[] _key;

    public AccountService(IAppDbContext db, IJwtTokenGenerator jwt, SessionGuard sessions, MailQueue mail,
        IOptions<EmailSettings> email, IOptions<JwtSettings> secret)
    {
        _db = db;
        _jwt = jwt;
        _sessions = sessions;
        _mail = mail;
        _email = email.Value;
        _key = Encoding.UTF8.GetBytes(secret.Value.Secret);
    }

    public bool CanResetPassword => _email.Enabled;

    public async Task SendCodeAsync(string email)
    {
        if (!CanResetPassword) throw new AppException("Password reset is not available yet.");
        var user = await FindAsync(email);
        if (user == null) return;

        var now = DateTime.UtcNow;
        await using var transaction = await _db.BeginTransactionAsync();
        await _db.LockAccountAsync(user.Id);
        var reset = await _db.PasswordResets.FindAsync(user.Id);
        if (reset == null) _db.PasswordResets.Add(reset = new PasswordReset { UserId = user.Id });
        if (now - reset.SentAt < BetweenCodes) return; // one is already on its way
        int sent = reset.SentAt.Date == now.Date ? reset.SentToday : 0;
        if (sent >= MaxCodesPerDay)
            throw new AppException("You asked for many codes today. Try again tomorrow.");

        var code = RandomNumberGenerator.GetInt32(1_000_000).ToString("D6");
        reset.CodeHash = Hash(user.Id, code);
        reset.ExpiresAt = now.AddMinutes(CodeMinutes);
        reset.Attempts = 0;
        reset.SentAt = now;
        reset.SentToday = sent + 1;
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        _mail.Add(Mails.Code(user.Email, code, CodeMinutes));
    }

    public async Task CheckCodeAsync(string email, string code)
    {
        await using var transaction = await _db.BeginTransactionAsync();
        await VerifyAsync(email, code, transaction);
    }

    public async Task<AuthResponse> ResetPasswordAsync(ResetRequest request)
    {
        AuthService.ValidatePassword(request.Password);
        await using var transaction = await _db.BeginTransactionAsync();
        var (user, reset) = await VerifyAsync(request.Email, request.Code, transaction);
        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password);
        user.TokenVersion += 1;
        _db.PasswordResets.Remove(reset);
        await _db.SaveChangesAsync();
        // Signed-out phones must not keep getting this player's notifications.
        await _db.PushSubscriptions.Where(s => s.UserId == user.Id).ExecuteDeleteAsync();
        await transaction.CommitAsync();
        _sessions.Changed(user.Id, user.TokenVersion);
        return new AuthResponse(user.Id, _jwt.Generate(user), user.Username, user.TotalPoints);
    }

    public async Task<AuthResponse> ChangePasswordAsync(Guid userId, string current, string password, string? endpoint)
    {
        AuthService.ValidatePassword(password ?? "");
        await using var transaction = await _db.BeginTransactionAsync();
        await _db.LockAccountAsync(userId);
        var user = await _db.Users.FindAsync(userId) ?? throw new AppException("User not found.");
        if (!BCrypt.Net.BCrypt.Verify(current ?? "", user.PasswordHash))
            throw new AppException("The password you have now isn't right.");
        if (current == password) throw new AppException("Choose a password that is different from the one you have now.");
        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(password);
        user.TokenVersion += 1;
        await _db.SaveChangesAsync();
        // Signed-out phones must not keep getting this player's notifications.
        await _db.PushSubscriptions.Where(s => s.UserId == userId && s.Endpoint != (endpoint ?? "")).ExecuteDeleteAsync();
        await transaction.CommitAsync();
        _sessions.Changed(user.Id, user.TokenVersion);
        return new AuthResponse(user.Id, _jwt.Generate(user), user.Username, user.TotalPoints);
    }

    // The lock makes parallel guesses count one by one.
    private async Task<(User User, PasswordReset Reset)> VerifyAsync(
        string email, string code, Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction transaction)
    {
        const string gone = "That code isn't right, or it has expired. Send a new one.";
        var user = await FindAsync(email) ?? throw new AppException(gone);
        await _db.LockAccountAsync(user.Id);
        var reset = await _db.PasswordResets.FindAsync(user.Id);
        if (reset == null || reset.ExpiresAt < DateTime.UtcNow) throw new AppException(gone);
        if (reset.Attempts >= MaxAttempts) throw new AppException("Too many tries. Send a new code.");

        var given = Hash(user.Id, new string((code ?? "").Where(char.IsAsciiDigit).ToArray()));
        if (CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(given), Encoding.ASCII.GetBytes(reset.CodeHash)))
            return (user, reset);

        reset.Attempts += 1;
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        int left = MaxAttempts - reset.Attempts;
        throw new AppException(left == 0 ? "Too many tries. Send a new code."
            : $"That code isn't right. You have {left} {(left == 1 ? "try" : "tries")} left.");
    }

    private Task<User?> FindAsync(string email)
    {
        var address = (email ?? "").Trim().ToLowerInvariant();
        return _db.Users.FirstOrDefaultAsync(u => u.Email == address);
    }

    private string Hash(Guid userId, string code) =>
        Convert.ToHexString(HMACSHA256.HashData(_key, Encoding.UTF8.GetBytes($"reset {userId:N} {code}")));

    public async Task<AccountContents> GetContentsAsync(Guid userId)
    {
        var points = await _db.Users.Where(u => u.Id == userId).Select(u => (int?)u.TotalPoints).FirstOrDefaultAsync()
            ?? throw new AppException("User not found.");
        return new AccountContents(
            await _db.Activities.CountAsync(a => a.UserId == userId && (a.Status == ActivityStatus.Completed || a.RejectCode != null)),
            await _db.Territories.CountAsync(t => t.OwnerUserId == userId),
            points,
            await _db.Friendships.CountAsync(f => (f.LowId == userId || f.HighId == userId) && f.AcceptedAt != null));
    }

    public async Task DeleteAsync(Guid userId, string password)
    {
        var user = await _db.Users.FindAsync(userId) ?? throw new AppException("User not found.");
        if (!BCrypt.Net.BCrypt.Verify(password ?? "", user.PasswordHash))
            throw new AppException("That password isn't right.");

        await using var transaction = await _db.BeginTransactionAsync();
        // No walk may take or give this land while it disappears.
        await _db.LockTerritoryClaimsAsync();

        // Other players' alerts name whoever caused them.
        var met = await _db.RivalScores.Where(r => r.WinnerId == userId).Select(r => r.LoserId).ToListAsync();
        met.AddRange(await _db.Friendships.Where(f => f.LowId == userId || f.HighId == userId)
            .Select(f => f.LowId == userId ? f.HighId : f.LowId).ToListAsync());
        var start = user.Username + " ";
        var friends = $"You and {user.Username} are friends!";
        await _db.Notifications.Where(n => met.Contains(n.UserId) && (n.Title.StartsWith(start) || n.Title == friends))
            .ExecuteDeleteAsync();

        await _db.Territories.Where(t => t.OwnerUserId == userId).ExecuteDeleteAsync();
        // The database removes activities, routes, points, alerts, friends and the rest with the user.
        await _db.Users.Where(u => u.Id == userId).ExecuteDeleteAsync();
        await transaction.CommitAsync();
        _sessions.Changed(userId, null);
    }
}
