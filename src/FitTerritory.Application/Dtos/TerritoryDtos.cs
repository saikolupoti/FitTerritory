namespace FitTerritory.Application.Dtos.Territories;

// Result of processing a completed loop into a territory (Phase 2: always "Created").
public record TerritoryResult(
    string Action,          // "Created" | "Captured" | "Defended" | "Shared"
    Guid TerritoryId,
    string TerritoryName,
    double AreaSqM,
    int BonusPoints,
    double OverlapPercentage,
    string? PreviousOwnerUsername,
    // Takeover points for this rival were already earned today.
    bool RepeatRival = false,
    // Whose land stayed inside this giant loop: the largest one's owner, and how many owners.
    string? KeptOwnerUsername = null,
    int KeptOwners = 0);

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
    int CaptureCount,
    // Outer ring of the base polygon as [lng, lat] pairs (SRID 4326) for map rendering.
    IReadOnlyList<double[]> Boundary,
    // Inner rings: ground inside the boundary that is not part of this base.
    IReadOnlyList<IReadOnlyList<double[]>> Holes,
    // The owner has not walked for a long time, so this land becomes free soon.
    bool Fading = false);

// One player and the bases they hold now, newest first.
public record PlayerTerritories(
    Guid UserId,
    string Username,
    string? City,
    IReadOnlyList<TerritorySummary> Bases);

public record RenameRequest(string Name);

// Land a rival took from the player recently, and where it is now.
public record LostLand(
    Guid TerritoryId, string? Name, string RivalUsername, DateTime At, double Lat, double Lng);

// One entry in a base's ownership timeline.
public record CaptureHistoryItem(
    Guid Id,
    string Action,              // "Created" | "Captured" | "Defended" | "Shared" | "Split"
    string? PreviousOwnerUsername,
    string NewOwnerUsername,
    double OverlapPercentage,
    DateTime CapturedAt);
