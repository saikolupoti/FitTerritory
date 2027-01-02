namespace FitTerritory.Application.Dtos.Activities;

// One completed walk in the user's history, including the walked track so the
// UI can draw the same route thumbnail shown on the finish card.
public record ActivityHistoryItem(
    Guid Id,
    int ActivityType,
    double DistanceMeters,
    int DurationSeconds,
    bool IsClosedRoute,
    string Status,
    DateTime StartTime,
    DateTime? EndTime,
    // Walked path as [lng, lat] pairs (SRID 4326); empty when no route was stored.
    IReadOnlyList<double[]> Route,
    // Indexes in Route where a new stretch begins after a GPS gap.
    IReadOnlyList<int>? RouteBreaks = null,
    // Set when the activity earned nothing, and why.
    string? RejectCode = null,
    string? RejectReason = null);
