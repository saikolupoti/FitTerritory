namespace FitTerritory.Application.Dtos.Progress;

// State: "none" | "safe" (active today) | "due" (active yesterday) | "resting" (yesterday was the rest day).
// NextRestDay is null when a rest day is ready now.
public record StreakInfo(int Count, int Best, string State, DateOnly? NextRestDay,
    // How much to walk in a day for it to count.
    double DailyMeters = Common.LocalDay.StreakMeters);

// Points needed to be on this level and to reach the next one.
public record LevelInfo(int Number, int Points, int From, int Next);

public record BadgeInfo(string Key, double Value, double Target);

// What other players may see: which badges were earned, never the numbers behind them.
public record PlayerBadges(Guid UserId, string Username, IReadOnlyList<string> Earned);

public record PersonalBests(double LongestMeters, int LongestSeconds, double? FastestSecondsPerKm);

// Meters has one entry per day, Monday first.
public record WeekInfo(DateOnly Start, double DistanceMeters, int DurationSeconds, int Activities, IReadOnlyList<double> Days);

public record ProgressResponse(
    LevelInfo Level,
    StreakInfo Streak,
    PersonalBests Bests,
    WeekInfo ThisWeek,
    WeekInfo LastWeek,
    double LastWeekByNowMeters, // last week's distance up to the same moment
    int TotalActivities,
    IReadOnlyList<BadgeInfo> Badges);

public record WeeklyGroupEntry(int Rank, Guid UserId, string Username, string? City, int Points);

public record WeeklyResult(int Rank, int Players, int Points);

// Entries is empty until the player's first counted activity of the week.
public record WeeklyGroupResponse(
    DateOnly WeekStart, IReadOnlyList<WeeklyGroupEntry> Entries, WeeklyResult? LastWeek);
