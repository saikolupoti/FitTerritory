namespace FitTerritory.Application.Dtos.Auth;

public record RegisterRequest(string Username, string Email, string Password, string? City);
