using FitTerritory.Application.Dtos.Activities;

namespace FitTerritory.Application.Interfaces;

public interface IActivityService
{
    Task<Guid> StartAsync(Guid userId, StartActivityRequest request);
    Task AddPointsAsync(Guid userId, Guid activityId, UploadPointsRequest request, bool replace = false);
    Task<CompleteActivityResponse> CompleteAsync(
        Guid userId, Guid activityId, int utcOffsetMinutes = 0, int pausedSeconds = 0);
    Task<IReadOnlyList<ActivityHistoryItem>> GetMineAsync(Guid userId, int limit = 50);
    Task<ActivitySummaryResponse> GetSummaryAsync(Guid userId, DateTimeOffset from, DateTimeOffset to);
}
