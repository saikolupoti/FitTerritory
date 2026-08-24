namespace FitTerritory.Application.Dtos.Leaderboards;

// One ranked row in a leaderboard.
public record LeaderboardEntry(
    int Rank,
    Guid UserId,
    string Username,
    string? City,
    double Value);   // points, kilometers, or base count depending on metric

// A full leaderboard response.
public record LeaderboardResult(
    string Metric,       // "points" | "distance" | "bases"
    string Scope,        // "global" | "city"
    string? City,
    IReadOnlyList<LeaderboardEntry> Entries);
