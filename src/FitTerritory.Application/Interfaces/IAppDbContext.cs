using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace FitTerritory.Application.Interfaces;

public interface IAppDbContext
{
    DbSet<User> Users { get; }
    DbSet<Activity> Activities { get; }
    DbSet<ActivityPoint> ActivityPoints { get; }
    DbSet<ActivityRawTrack> ActivityRawTracks { get; }
    DbSet<Territory> Territories { get; }
    DbSet<Capture> Captures { get; }
    DbSet<Notification> Notifications { get; }
    DbSet<WeeklyScore> WeeklyScores { get; }

    Task<IDbContextTransaction> BeginTransactionAsync();
    Task LockActivityAsync(Guid activityId);
    Task LockTerritoryClaimsAsync();
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}
