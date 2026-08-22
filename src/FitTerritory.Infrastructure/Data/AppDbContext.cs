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
    }
}
