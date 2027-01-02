using FitTerritory.Application.Dtos.Territories;
using FitTerritory.Domain.Entities;
using NetTopologySuite.Geometries;

namespace FitTerritory.Application.Interfaces;

// Ground a route may claim, largest first. HiddenAll: the route never left its privacy zones.
// `Giant`: loops so large that other players keep their land inside them.
public record ClaimPlan(IReadOnlyList<Polygon> Areas, bool HiddenAll, string? City, IReadOnlyList<Polygon>? Giant = null);

public interface ITerritoryService
{
    // Work out what a route may claim and its city. Calls an external service, so do
    // this before taking the shared territory lock.
    Task<ClaimPlan> PlanClaimAsync(
        Guid userId, IReadOnlyList<ActivityPoint> points, IReadOnlyList<int>? breaks = null, bool rode = false);

    // Create, extend, share or capture territory from a completed valid route.
    // The caller must hold the shared territory lock.
    Task<TerritoryResult?> ProcessLoopAsync(
        Activity activity, IReadOnlyList<ActivityPoint> points, ClaimPlan plan, int utcOffsetMinutes = 0);

    Task<IReadOnlyList<TerritorySummary>> GetMineAsync(Guid userId);
    Task<IReadOnlyList<TerritorySummary>> GetNearbyAsync(double lat, double lng, double radiusMeters);
    Task<TerritorySummary?> GetByIdAsync(Guid id);

    // A player and their bases for the map, or null when there is no such player.
    Task<PlayerTerritories?> GetPlayerAsync(Guid userId);

    // Give an own base a name that everyone sees on the map.
    Task<TerritorySummary> RenameAsync(Guid userId, Guid territoryId, string name);

    // Land rivals took in the last two weeks that the player has not answered yet.
    Task<IReadOnlyList<LostLand>> GetLostAsync(Guid userId);

    // Ownership timeline (created / captured / defended) for a base.
    Task<IReadOnlyList<CaptureHistoryItem>> GetHistoryAsync(Guid territoryId);
}
