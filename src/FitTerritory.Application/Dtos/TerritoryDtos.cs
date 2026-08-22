namespace FitTerritory.Application.Dtos.Territories;

// Result of processing a completed loop into a territory (Phase 2: always "Created").
public record TerritoryResult(
    string Action,          // "Created" | "Captured" | "Defended"
    Guid TerritoryId,
    string TerritoryName,
    double AreaSqM,
    int BonusPoints,
    double OverlapPercentage,
    string? PreviousOwnerUsername);

// Summary of a territory for list/detail responses. Center is the polygon centroid.
public record TerritorySummary(
    Guid Id,
    string Name,
    Guid OwnerUserId,
    string? OwnerUsername,
    double AreaSqM,
    string DistanceBand,
    string? City,
    double CenterLat,
    double CenterLng,
    DateTime CapturedAt,
    int CaptureCount);
