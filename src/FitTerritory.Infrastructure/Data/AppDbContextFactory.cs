using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace FitTerritory.Infrastructure.Data;

// Scaffolding must not execute API startup, which applies migrations. This
// design-time context builds the model without connecting to any database.
// `database update` does connect: set ConnectionStrings__Default to choose the target.
public sealed class AppDbContextFactory : IDesignTimeDbContextFactory<AppDbContext>
{
    public AppDbContext CreateDbContext(string[] args)
    {
        var connection = Environment.GetEnvironmentVariable("ConnectionStrings__Default")
            ?? "Host=localhost;Database=FitTerritoryDesignTime;Username=design_time";
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(connection,
                npgsql => npgsql.UseNetTopologySuite())
            .Options;
        return new AppDbContext(options);
    }
}
