using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FitTerritory.Application.Interfaces;

public interface IAppDbContext
{
    DbSet<User> Users { get; }
    DbSet<Activity> Activities { get; }
    DbSet<ActivityPoint> ActivityPoints { get; }
    DbSet<Territory> Territories { get; }
    DbSet<Capture> Captures { get; }
    DbSet<Notification> Notifications { get; }

    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}
