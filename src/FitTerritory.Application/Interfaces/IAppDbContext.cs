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

    DbSet<Friendship> Friendships { get; }
    DbSet<UserBlock> UserBlocks { get; }
    DbSet<RivalScore> RivalScores { get; }
    DbSet<PushSubscription> PushSubscriptions { get; }
    DbSet<PushSettings> PushSettings { get; }
    DbSet<PushKey> PushKeys { get; }
    DbSet<PasswordReset> PasswordResets { get; }

    Task<IDbContextTransaction> BeginTransactionAsync();
    Task LockActivityAsync(Guid activityId);
    Task LockTerritoryClaimsAsync();
    Task LockPairAsync(Guid low, Guid high);
    Task LockAccountAsync(Guid userId);

    // Does nothing when there already is one.
    Task AddPushKeyAsync(PushKey key);
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}
