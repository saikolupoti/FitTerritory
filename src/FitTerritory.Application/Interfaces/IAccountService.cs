using FitTerritory.Application.Dtos.Auth;

namespace FitTerritory.Application.Interfaces;

public interface IAccountService
{
    // False until an email service is set up; the app then hides "Forgot password?".
    bool CanResetPassword { get; }

    // Emails a code if the account exists. Says nothing when it does not.
    Task SendCodeAsync(string email);

    // Throws unless the code is right. It keeps working until a new password is saved.
    Task CheckCodeAsync(string email, string code);

    // Saves the new password, ends every other session and signs in.
    Task<AuthResponse> ResetPasswordAsync(ResetRequest request);

    // Needs the present password. Ends every other session; this one continues with the new token.
    // `endpoint`: this phone's notification address, which keeps working.
    Task<AuthResponse> ChangePasswordAsync(Guid userId, string current, string password, string? endpoint);

    Task<AccountContents> GetContentsAsync(Guid userId);

    // Removes the account and everything that belongs to it, for ever.
    Task DeleteAsync(Guid userId, string password);
}
