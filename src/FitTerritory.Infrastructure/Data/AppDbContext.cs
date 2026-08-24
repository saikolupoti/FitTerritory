using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FitTerritory.Infrastructure.Data;

public class AppDbContext : DbContext, IAppDbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<User> Users => Set<User>();
    public DbSet<Activity> Activities => Set<Activity>();
    public DbSet<ActivityPoint> ActivityPoints => Set<ActivityPoint>();
    public DbSet<Territory> Territories => Set<Territory>();
    public DbSet<Capture> Captures => Set<Capture>();
    public DbSet<Notification> Notifications => Set<Notification>();

    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.HasPostgresExtension("postgis");

        builder.Entity<User>(e =>
        {
            e.HasKey(u => u.Id);
            e.HasIndex(u => u.Email).IsUnique();
            e.Property(u => u.Username).HasMaxLength(50).IsRequired();
            e.Property(u => u.Email).HasMaxLength(200).IsRequired();
        });

        builder.Entity<Activity>(e =>
        {
            e.HasKey(a => a.Id);
            e.HasIndex(a => a.UserId);
            // Store the route as a PostGIS geometry with a GiST spatial index.
            e.Property(a => a.RouteLine).HasColumnType("geometry(LineString,4326)");
            e.HasIndex(a => a.RouteLine).HasMethod("gist");
            e.HasOne(a => a.User)
                .WithMany(u => u.Activities)
                .HasForeignKey(a => a.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<ActivityPoint>(e =>
        {
            e.HasKey(p => p.Id);
            e.HasIndex(p => p.ActivityId);
            e.HasOne(p => p.Activity)
                .WithMany(a => a.Points)
                .HasForeignKey(p => p.ActivityId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<Territory>(e =>
        {
            e.HasKey(t => t.Id);
            e.HasIndex(t => t.OwnerUserId);
            e.Property(t => t.Name).HasMaxLength(120).IsRequired();
            e.Property(t => t.DistanceBand).HasMaxLength(20);
            // PostGIS polygon with a GiST spatial index for fast overlap/nearby queries.
            e.Property(t => t.Polygon).HasColumnType("geometry(Polygon,4326)");
            e.HasIndex(t => t.Polygon).HasMethod("gist");
            // Optimistic concurrency for safe captures (Phase 3).
            e.Property(t => t.Version).IsConcurrencyToken();
            e.HasOne(t => t.Owner)
                .WithMany()
                .HasForeignKey(t => t.OwnerUserId)
                .OnDelete(DeleteBehavior.Restrict);
        });

        builder.Entity<Capture>(e =>
        {
            e.HasKey(c => c.Id);
            e.HasIndex(c => c.TerritoryId);
            e.Property(c => c.Action).HasMaxLength(20);
            e.HasOne(c => c.Territory)
                .WithMany(t => t.Captures)
                .HasForeignKey(c => c.TerritoryId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<Notification>(e =>
        {
            e.HasKey(n => n.Id);
            e.HasIndex(n => new { n.UserId, n.IsRead });
            e.Property(n => n.Type).HasMaxLength(40).IsRequired();
            e.Property(n => n.Title).HasMaxLength(160).IsRequired();
            e.Property(n => n.Body).HasMaxLength(500).IsRequired();
            e.HasOne(n => n.User)
                .WithMany()
                .HasForeignKey(n => n.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });
    }
}
