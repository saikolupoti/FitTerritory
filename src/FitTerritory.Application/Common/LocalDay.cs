namespace FitTerritory.Application.Common;

// Streaks and weeks follow the user's calendar day, not the server's UTC day.
public static class LocalDay
{
    private const int MinOffsetMinutes = -12 * 60;
    private const int MaxOffsetMinutes = 14 * 60;

    // One missed day in any seven is a rest day and does not end a streak.
    public const int RestEveryDays = 7;

    // A day counts for the streak once this much was walked or run in it.
    public const double StreakMeters = 250;

    public static void ValidateOffset(int utcOffsetMinutes)
    {
        if (utcOffsetMinutes is < MinOffsetMinutes or > MaxOffsetMinutes)
            throw new AppException("The UTC offset is invalid.");
    }

    public static DateOnly Of(DateTime utc, int utcOffsetMinutes) =>
        DateOnly.FromDateTime(utc.AddMinutes(utcOffsetMinutes));

    // The Monday of the week a day belongs to.
    public static DateOnly WeekOf(DateOnly day) => day.AddDays(-(((int)day.DayOfWeek + 6) % 7));

    // When a local day begins, in UTC.
    public static DateTime StartUtc(DateOnly day, int utcOffsetMinutes) =>
        DateTime.SpecifyKind(day.ToDateTime(TimeOnly.MinValue).AddMinutes(-utcOffsetMinutes), DateTimeKind.Utc);

    public static bool RestReady(DateOnly? restDay, DateOnly missed) =>
        restDay is not { } last || missed >= last.AddDays(RestEveryDays);

    // Streak after an activity on the given day. Late uploads never rewind it.
    public static (int Streak, DateOnly LastDay, DateOnly? RestDay) Advance(
        int streak, DateOnly? lastDay, DateOnly? restDay, DateOnly day)
    {
        if (lastDay is { } last && day <= last)
            // A late upload shows they did walk on the rest day of this streak: give it back.
            return day == restDay && last.DayNumber - day.DayNumber <= streak
                ? (streak + 1, last, null)
                : (streak, last, restDay);
        if (lastDay == day.AddDays(-1)) return (streak + 1, day, restDay);
        if (lastDay == day.AddDays(-2) && RestReady(restDay, day.AddDays(-1)))
            return (streak + 1, day, day.AddDays(-1));
        return (1, day, restDay);
    }

    // A streak is alive until more local days pass without an activity than a rest day covers.
    public static int Current(int streak, DateOnly? lastDay, DateOnly? restDay, DateOnly today) =>
        lastDay is { } last && (last >= today.AddDays(-1) ||
            (last == today.AddDays(-2) && RestReady(restDay, today.AddDays(-1)))) ? streak : 0;
}
