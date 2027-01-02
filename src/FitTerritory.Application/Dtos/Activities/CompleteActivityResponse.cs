using FitTerritory.Application.Dtos.Territories;

namespace FitTerritory.Application.Dtos.Activities;

public record CompleteActivityResponse(
    Guid ActivityId,
    double DistanceMeters,
    int DurationSeconds,
    bool IsClosedRoute,
    int PointsEarned,
    string Status,
    TerritoryResult? Territory = null,
    int StreakCount = 0,
    string? RejectReason = null,
    string? Note = null,
    IReadOnlyList<double[]>? Route = null,
    bool IsReplay = false,
    bool HasOriginalReceipt = true,
    IReadOnlyList<int>? RouteBreaks = null,
    string? RejectCode = null);
