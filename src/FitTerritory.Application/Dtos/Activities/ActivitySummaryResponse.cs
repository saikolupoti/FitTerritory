namespace FitTerritory.Application.Dtos.Activities;

public record ActivitySummaryResponse(
    double TodayDistanceMeters,
    int TodayDurationSeconds,
    int TodayActivities,
    double TotalDistanceMeters,
    int TotalActivities);
