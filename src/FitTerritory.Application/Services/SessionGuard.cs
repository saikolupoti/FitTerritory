using System.Collections.Concurrent;
using FitTerritory.Application.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace FitTerritory.Application.Services;

// Sign-in tokens last for weeks. This ends them early after a new password or a deleted account.
// The answer is remembered for a few minutes, so requests do not each ask the database.
public class SessionGuard
{
    private static readonly TimeSpan Keep = TimeSpan.FromMinutes(5);
    private const int MaxRemembered = 20_000;

    private readonly ConcurrentDictionary<Guid, (int? Version, DateTime Until)> _known = new();

    public async Task<bool> AllowsAsync(IAppDbContext db, Guid userId, int version)
    {
        var now = DateTime.UtcNow;
        if (!_known.TryGetValue(userId, out var known) || known.Until < now)
        {
            var current = await db.Users.Where(u => u.Id == userId).Select(u => (int?)u.TokenVersion).FirstOrDefaultAsync();
            if (_known.Count >= MaxRemembered) _known.Clear();
            _known[userId] = known = (current, now + Keep);
        }
        return known.Version == version;
    }

    // Null: the account is gone.
    public void Changed(Guid userId, int? version) => _known[userId] = (version, DateTime.UtcNow + Keep);
}
