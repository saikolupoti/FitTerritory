using FitTerritory.Application.Dtos.Territories;

namespace FitTerritory.Application.Dtos.Activities;

public record CompleteActivityResponse(
    Guid ActivityId,
    double DistanceMeters,
    int DurationSeconds,
    bool IsClosedRoute,
    int PointsEarned,
    string Status,
    TerritoryResult? Territory = null);
