using FitTerritory.Application.Dtos.Territories;
using FitTerritory.Domain.Entities;

namespace FitTerritory.Application.Interfaces;

public interface ITerritoryService
{
    // City the route is in, or null. Calls an external service, so resolve it
    // before taking the shared territory lock.
    Task<string?> ResolveCityAsync(IReadOnlyList<ActivityPoint> points, IReadOnlyList<int>? breaks = null);

    // Create, extend, share or capture territory from a completed valid route.
    // The caller must hold the shared territory lock.
    Task<TerritoryResult?> ProcessLoopAsync(
        Activity activity, IReadOnlyList<ActivityPoint> points, string? city);

    Task<IReadOnlyList<TerritorySummary>> GetMineAsync(Guid userId);
    Task<IReadOnlyList<TerritorySummary>> GetNearbyAsync(double lat, double lng, double radiusMeters);
    Task<TerritorySummary?> GetByIdAsync(Guid id);

    // A player and their bases for the map, or null when there is no such player.
    Task<PlayerTerritories?> GetPlayerAsync(Guid userId);

    // Ownership timeline (created / captured / defended) for a base.
    Task<IReadOnlyList<CaptureHistoryItem>> GetHistoryAsync(Guid territoryId);
}
