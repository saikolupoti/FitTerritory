using FitTerritory.Application.Common;
using FitTerritory.Application.Interfaces;
using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace FitTerritory.Infrastructure.Data;

public class AppDbContext : DbContext, IAppDbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<User> Users => Set<User>();
    public DbSet<Activity> Activities => Set<Activity>();
    public DbSet<ActivityPoint> ActivityPoints => Set<ActivityPoint>();
    public DbSet<ActivityRawTrack> ActivityRawTracks => Set<ActivityRawTrack>();
    public DbSet<Territory> Territories => Set<Territory>();
    public DbSet<Capture> Captures => Set<Capture>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<WeeklyScore> WeeklyScores => Set<WeeklyScore>();

    public DbSet<Friendship> Friendships => Set<Friendship>();
    public DbSet<UserBlock> UserBlocks => Set<UserBlock>();
    public DbSet<RivalScore> RivalScores => Set<RivalScore>();
    public DbSet<PushSubscription> PushSubscriptions => Set<PushSubscription>();
    public DbSet<PushSettings> PushSettings => Set<PushSettings>();
    public DbSet<PushKey> PushKeys => Set<PushKey>();
    public DbSet<PasswordReset> PasswordResets => Set<PasswordReset>();

    public Task<IDbContextTransaction> BeginTransactionAsync() =>
        Database.BeginTransactionAsync(System.Data.IsolationLevel.ReadCommitted);

    public Task LockActivityAsync(Guid activityId)
    {
        RequireTransaction();
        // Stable PostgreSQL key, including activities not yet inserted. Hash collisions
        // only serialize unrelated requests; the primary key still defines identity.
        return Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({activityId.ToString("D")}, 0))");
    }

    public Task LockTerritoryClaimsAsync()
    {
        RequireTransaction();
        // The two-int key space is separate from activity keys. Serialize completions
        // globally: locking existing rows alone misses overlapping newly-created claims.
        // Also protects reward/streak updates across different activities for one user.
        return Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(1179931218, 1)");
    }

    // Two people can add each other at the same moment; the pair may not have a row yet.
    public Task LockPairAsync(Guid low, Guid high)
    {
        RequireTransaction();
        return Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({$"friends {low:D} {high:D}"}, 0))");
    }

    public Task LockAccountAsync(Guid userId)
    {
        RequireTransaction();
        return Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtextextended({$"account {userId:D}"}, 0))");
    }

    public Task AddPushKeyAsync(PushKey key) => Database.ExecuteSqlInterpolatedAsync(
        $"INSERT INTO \"PushKeys\" (\"Id\", \"PublicKey\", \"PrivateKey\") VALUES ({key.Id}, {key.PublicKey}, {key.PrivateKey}) ON CONFLICT DO NOTHING");

    private void RequireTransaction()
    {
        if (Database.CurrentTransaction == null)
            throw new InvalidOperationException("Activity mutations require a database transaction.");
    }

    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.HasPostgresExtension("postgis");
        builder.HasDbFunction(typeof(DbJson).GetMethod(nameof(DbJson.Contains))!, f =>
        {
            f.HasName("jsonb_contains").IsBuiltIn();
            f.HasParameter("json").HasStoreType("jsonb");
            f.HasParameter("part").HasStoreType("jsonb");
        });

        builder.Entity<User>(e =>
        {
            e.HasKey(u => u.Id);
            e.HasIndex(u => u.Email).IsUnique();
            e.Property(u => u.Username).HasMaxLength(50).IsRequired();
            e.Property(u => u.Email).HasMaxLength(200).IsRequired();
            e.Property(u => u.InviteCode).HasMaxLength(20);
            e.HasIndex(u => u.InviteCode).IsUnique();
        });

        builder.Entity<Activity>(e =>
        {
            e.HasKey(a => a.Id);
            // Finds a user's activities, and totals distance without reading the wide rows.
            e.HasIndex(a => new { a.UserId, a.Status }).IncludeProperties(a => a.DistanceMeters);
            e.Property(a => a.RejectCode).HasMaxLength(10);
            e.Property(a => a.CompletionReceiptJson).HasColumnType("jsonb");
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

        // A separate table, so ordinary activity queries never load these large rows.
        builder.Entity<ActivityRawTrack>(e =>
        {
            e.HasKey(t => t.ActivityId);
            e.Property(t => t.ReadingsJson).HasColumnType("jsonb");
            e.HasOne(t => t.Activity)
                .WithOne()
                .HasForeignKey<ActivityRawTrack>(t => t.ActivityId)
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

        builder.Entity<WeeklyScore>(e =>
        {
            e.HasKey(s => new { s.UserId, s.WeekStart });
            e.HasIndex(s => new { s.WeekStart, s.GroupNumber });
            e.HasOne(s => s.User)
                .WithMany()
                .HasForeignKey(s => s.UserId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<Friendship>(e =>
        {
            e.HasKey(f => new { f.LowId, f.HighId });
            e.HasIndex(f => f.HighId);
            e.HasOne<User>().WithMany().HasForeignKey(f => f.LowId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<User>().WithMany().HasForeignKey(f => f.HighId).OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<UserBlock>(e =>
        {
            e.HasKey(b => new { b.UserId, b.BlockedUserId });
            e.HasOne<User>().WithMany().HasForeignKey(b => b.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<User>().WithMany().HasForeignKey(b => b.BlockedUserId).OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<RivalScore>(e =>
        {
            e.HasKey(r => new { r.WinnerId, r.LoserId });
            e.HasIndex(r => r.LoserId);
            e.Property(r => r.LastBaseName).HasMaxLength(120);
            e.HasOne<User>().WithMany().HasForeignKey(r => r.WinnerId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne<User>().WithMany().HasForeignKey(r => r.LoserId).OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<PushSubscription>(e =>
        {
            e.HasKey(s => s.Id);
            e.HasIndex(s => s.UserId);
            e.HasIndex(s => s.Endpoint).IsUnique();
            e.Property(s => s.Endpoint).HasMaxLength(1000).IsRequired();
            e.Property(s => s.P256dh).HasMaxLength(100).IsRequired();
            e.Property(s => s.Auth).HasMaxLength(40).IsRequired();
            e.HasOne(s => s.User).WithMany().HasForeignKey(s => s.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<PushSettings>(e =>
        {
            e.HasKey(s => s.UserId);
            e.HasOne(s => s.User).WithOne().HasForeignKey<PushSettings>(s => s.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<PasswordReset>(e =>
        {
            e.HasKey(r => r.UserId);
            e.Property(r => r.CodeHash).HasMaxLength(64).IsRequired();
            e.HasOne<User>().WithOne().HasForeignKey<PasswordReset>(r => r.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        builder.Entity<PushKey>(e => e.Property(k => k.Id).ValueGeneratedNever());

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
