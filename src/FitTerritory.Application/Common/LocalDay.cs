namespace FitTerritory.Application.Common;

// Streaks follow the user's calendar day, not the server's UTC day.
public static class LocalDay
{
    private const int MinOffsetMinutes = -12 * 60;
    private const int MaxOffsetMinutes = 14 * 60;

    public static void ValidateOffset(int utcOffsetMinutes)
    {
        if (utcOffsetMinutes is < MinOffsetMinutes or > MaxOffsetMinutes)
            throw new AppException("The UTC offset is invalid.");
    }

    public static DateOnly Of(DateTime utc, int utcOffsetMinutes) =>
        DateOnly.FromDateTime(utc.AddMinutes(utcOffsetMinutes));

    // Streak after an activity on the given day. Late uploads never rewind it.
    public static (int Streak, DateOnly LastDay) Advance(int streak, DateOnly? lastDay, DateOnly day)
    {
        if (lastDay is { } last && day <= last) return (streak, last);
        return (lastDay == day.AddDays(-1) ? streak + 1 : 1, day);
    }

    // A streak is alive until a full local day passes without an activity.
    public static int Current(int streak, DateOnly? lastDay, DateOnly today) =>
        lastDay is { } last && last >= today.AddDays(-1) ? streak : 0;
}
