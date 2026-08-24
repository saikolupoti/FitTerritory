using FitTerritory.Application.Dtos.Leaderboards;

namespace FitTerritory.Application.Interfaces;

public interface ILeaderboardService
{
    // metric: "points" | "distance" | "bases"
    // scope:  "global" | "city" (city scope requires a city, or falls back to
    //         the requesting user's own city)
    Task<LeaderboardResult> GetAsync(
        string metric, string scope, string? city, Guid requestingUserId, int limit = 20);
}
