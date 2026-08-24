using FitTerritory.Application.Dtos.Territories;
using FitTerritory.Domain.Entities;

namespace FitTerritory.Application.Interfaces;

public interface ITerritoryService
{
    // Create (Phase 2) or later capture a territory from a completed valid loop.
    Task<TerritoryResult?> ProcessLoopAsync(Activity activity, IReadOnlyList<ActivityPoint> points);

    Task<IReadOnlyList<TerritorySummary>> GetMineAsync(Guid userId);
    Task<IReadOnlyList<TerritorySummary>> GetNearbyAsync(double lat, double lng, double radiusMeters);
    Task<TerritorySummary?> GetByIdAsync(Guid id);

    // Ownership timeline (created / captured / defended) for a base.
    Task<IReadOnlyList<CaptureHistoryItem>> GetHistoryAsync(Guid territoryId);
}
