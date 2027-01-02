using FitTerritory.Application.Dtos.Progress;
using FitTerritory.Domain.Entities;

namespace FitTerritory.Application.Interfaces;

public interface IProgressService
{
    Task<ProgressResponse> GetAsync(Guid userId, int utcOffsetMinutes);
    Task<PlayerBadges?> GetBadgesAsync(Guid userId); // null when there is no such player
    Task<WeeklyGroupResponse> GetWeeklyGroupAsync(Guid userId, int utcOffsetMinutes);

    // Call while holding the territory-claims lock: it keeps groups at their size.
    Task RecordAsync(User user, int points, DateOnly day);
}
