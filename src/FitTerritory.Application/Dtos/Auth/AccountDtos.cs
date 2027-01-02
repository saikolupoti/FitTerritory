namespace FitTerritory.Application.Dtos.Auth;

public record ForgotRequest(string Email);
public record CodeRequest(string Email, string Code);
public record ResetRequest(string Email, string Code, string Password);
public record DeleteAccountRequest(string Password);
public record ChangePasswordRequest(string Current, string Password, string? Endpoint = null);

// What disappears with an account, shown before it is deleted.
public record AccountContents(int Activities, int Bases, int Points, int Friends);
