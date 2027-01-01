using FitTerritory.Application.Dtos.Progress;
using FitTerritory.Domain.Entities;

namespace FitTerritory.Application.Common;

// Each level takes 200 points (about 2 km) more than the one before it: 0, 200, 600, 1200, 2000...
public static class Levels
{
    public static int From(int level) => (int)Math.Min(int.MaxValue, 100L * level * (level - 1));

    public static LevelInfo Of(int points)
    {
        points = Math.Max(0, points);
        int level = (int)((1 + Math.Sqrt(1 + points / 25.0)) / 2);
        // Correct any rounding of the square root at the exact boundary.
        while (From(level + 1) <= points) level++;
        while (From(level) > points) level--;
        return new LevelInfo(level, points, From(level), From(level + 1));
    }

    public static StreakInfo StreakOf(User user, DateOnly today)
    {
        var (last, rest) = (user.LastActivityDate, user.LastRestDay);
        int count = LocalDay.Current(user.StreakCount, last, rest, today);
        var state = count == 0 ? "none"
            : last >= today ? "safe"
            : last == today.AddDays(-1) ? "due"
            : "resting";
        // While resting, today is the last chance, so the next rest day counts from yesterday.
        if (state == "resting") rest = today.AddDays(-1);
        DateOnly? next = LocalDay.RestReady(rest, today) ? null : rest!.Value.AddDays(LocalDay.RestEveryDays);
        return new StreakInfo(count, Math.Max(user.BestStreak, count), state, next);
    }
}
