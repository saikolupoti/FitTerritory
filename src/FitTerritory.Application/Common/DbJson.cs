namespace FitTerritory.Application.Common;

// Usable only inside database queries; AppDbContext maps it to PostgreSQL's jsonb_contains.
public static class DbJson
{
    public static bool Contains(string json, string part) =>
        throw new NotSupportedException("This runs only in a database query.");
}
