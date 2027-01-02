using System.Net;
using System.Text.Json;
using FitTerritory.Application.Common;

namespace FitTerritory.Tests;

public class ProgressRuleTests
{
    private static readonly DateOnly Day = new(2026, 12, 9); // a Wednesday

    [Fact]
    public void One_missed_day_in_seven_keeps_the_streak()
    {
        var (streak, last, rest) = LocalDay.Advance(5, Day, null, Day.AddDays(2));
        Assert.Equal((6, Day.AddDays(2), Day.AddDays(1)), (streak, last, rest!.Value));

        // A second miss within seven days ends it; seven days after the first one it does not.
        Assert.Equal(1, LocalDay.Advance(7, Day.AddDays(6), rest, Day.AddDays(8)).Streak);
        Assert.Equal(8, LocalDay.Advance(7, Day.AddDays(7), rest, Day.AddDays(9)).Streak);
        // Two missed days in a row always end it.
        Assert.Equal(1, LocalDay.Advance(5, Day, null, Day.AddDays(3)).Streak);
    }

    [Fact]
    public void What_is_shown_matches_what_the_next_walk_will_do()
    {
        foreach (var rest in new DateOnly?[] { null, Day.AddDays(-20), Day.AddDays(-7), Day.AddDays(-6), Day.AddDays(-5), Day.AddDays(-1) })
            for (int gap = 0; gap <= 4; gap++)
            {
                var today = Day.AddDays(gap);
                int shown = LocalDay.Current(4, Day, rest, today);
                int after = LocalDay.Advance(4, Day, rest, today).Streak;
                Assert.Equal(gap == 0 ? 4 : shown + 1, after);
            }
    }

    [Fact]
    public void A_late_upload_for_the_rest_day_gives_it_back_once()
    {
        var (streak, last, rest) = LocalDay.Advance(5, Day, null, Day.AddDays(2));
        var late = LocalDay.Advance(streak, last, rest, Day.AddDays(1));
        Assert.Equal((7, last, (DateOnly?)null), late);
        Assert.Equal(late, LocalDay.Advance(late.Streak, late.LastDay, late.RestDay, Day.AddDays(1)));
        // A rest day from a streak that has since ended is not added to the new one.
        Assert.Equal((1, Day.AddDays(5), rest), LocalDay.Advance(1, Day.AddDays(5), rest, Day.AddDays(1)));
    }

    [Fact]
    public void Weeks_start_on_monday_and_days_at_local_midnight()
    {
        Assert.Equal(new DateOnly(2026, 12, 7), LocalDay.WeekOf(Day));
        Assert.Equal(new DateOnly(2026, 12, 7), LocalDay.WeekOf(new(2026, 12, 7)));
        Assert.Equal(new DateOnly(2026, 12, 7), LocalDay.WeekOf(new(2026, 12, 13)));
        Assert.Equal(new DateOnly(2026, 12, 28), LocalDay.WeekOf(new(2027, 1, 3)));
        Assert.Equal(new DateTime(2026, 12, 8, 18, 30, 0), LocalDay.StartUtc(Day, 330));
    }

    [Fact]
    public void Levels_never_skip_or_overlap()
    {
        Assert.Equal((1, 0, 200), Parts(0));
        Assert.Equal((1, 0, 200), Parts(199));
        Assert.Equal((2, 200, 600), Parts(200));
        Assert.Equal((3, 600, 1200), Parts(600));
        for (int points = 0; points < 200_000; points += 1)
        {
            var level = Levels.Of(points);
            Assert.True(level.From <= points && points < level.Next && level.Next == Levels.From(level.Number + 1));
        }
        Assert.True(Levels.Of(int.MaxValue - 1).Number > 4000);
        Assert.Equal(1, Levels.Of(-5).Number);
    }

    private static (int, int, int) Parts(int points) =>
        Levels.Of(points) is var l ? (l.Number, l.From, l.Next) : default;
}

public class ProgressApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _api;

    // An offset that makes it noon for the player, so a walk an hour ago is always "today".
    private readonly int _noon = (int)(12 * 60 - DateTime.UtcNow.TimeOfDay.TotalMinutes);

    public ProgressApiTests(ApiFactory api) => _api = api;

    private async Task<JsonElement> WalkAsync(Player player, int daysAgo, Place place, double meters = 300, bool loop = false)
    {
        var start = DateTime.UtcNow.AddDays(-daysAgo).AddHours(-3);
        var corners = loop
            ? new[] { (0d, 0d), (meters, 0), (meters, meters), (0, meters), (0, 0) }
            : new[] { (0d, 0d), (meters, 0) };
        return await player.CompleteAsync(await player.UploadAsync(place.Walk(start, corners)), _noon);
    }

    private Task<JsonElement> ProgressAsync(Player player) => player.GetAsync($"/api/progress?utcOffsetMinutes={_noon}");
    private Task<JsonElement> GroupAsync(Player player) => player.GetAsync($"/api/progress/weekly-group?utcOffsetMinutes={_noon}");
    private static double Badge(JsonElement progress, string key) => progress.GetProperty("badges").EnumerateArray()
        .Single(b => b.GetProperty("key").GetString() == key).GetProperty("value").GetDouble();

    [DatabaseFact]
    public async Task A_new_player_has_empty_but_complete_progress()
    {
        var a = await _api.JoinAsync();
        var p = await ProgressAsync(a);
        Assert.Equal(1, p.GetProperty("level").GetProperty("number").GetInt32());
        Assert.Equal("none", p.GetProperty("streak").GetProperty("state").GetString());
        Assert.Equal(JsonValueKind.Null, p.GetProperty("bests").GetProperty("fastestSecondsPerKm").ValueKind);
        Assert.Equal(7, p.GetProperty("thisWeek").GetProperty("days").GetArrayLength());
        Assert.All(p.GetProperty("badges").EnumerateArray(), b => Assert.Equal(0, b.GetProperty("value").GetDouble()));
        var g = await GroupAsync(a);
        Assert.Equal(0, g.GetProperty("entries").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, g.GetProperty("lastWeek").ValueKind);
    }

    [DatabaseFact]
    public async Task A_missed_day_uses_the_rest_day_and_a_second_one_ends_the_streak()
    {
        var (a, place) = (await _api.JoinAsync(), new Place());
        Assert.Equal(1, (await WalkAsync(a, 5, place)).GetProperty("streakCount").GetInt32());
        Assert.Equal(2, (await WalkAsync(a, 3, place)).GetProperty("streakCount").GetInt32()); // rested on day 4
        Assert.Equal(1, (await WalkAsync(a, 1, place)).GetProperty("streakCount").GetInt32()); // day 2: too soon
        var streak = (await a.GetAsync($"/api/auth/me?utcOffsetMinutes={_noon}")).GetProperty("streak");
        Assert.Equal("due", streak.GetProperty("state").GetString());
        Assert.Equal(2, streak.GetProperty("best").GetInt32());
        Assert.NotEqual(JsonValueKind.Null, streak.GetProperty("nextRestDay").ValueKind);
        await WalkAsync(a, 0, place);
        streak = (await ProgressAsync(a)).GetProperty("streak");
        Assert.Equal(("safe", 2), (streak.GetProperty("state").GetString(), streak.GetProperty("count").GetInt32()));
    }

    [DatabaseFact]
    public async Task Bests_badges_and_week_come_from_counted_walks_only()
    {
        var (a, b, place) = (await _api.JoinAsync(), await _api.JoinAsync(), new Place());
        await WalkAsync(a, 0, place, 400, loop: true);
        var id = await b.UploadAsync(place.Walk(DateTime.UtcNow.AddHours(-1), (0, 0), (400, 0), (400, 400), (0, 400), (0, 0)));
        await b.CompleteAsync(id, _noon);
        await b.CompleteAsync(id, _noon); // a retry changes nothing

        var p = await ProgressAsync(b);
        foreach (var key in new[] { "first-walk", "first-base", "first-loop", "first-capture", "captures-10" })
            Assert.Equal(1, Badge(p, key));
        Assert.InRange(Badge(p, "total-25"), 1.55, 1.65);
        Assert.InRange(p.GetProperty("bests").GetProperty("longestMeters").GetDouble(), 1550, 1650);
        Assert.InRange(p.GetProperty("bests").GetProperty("fastestSecondsPerKm").GetDouble(), 690, 740); // 1.4 m/s
        Assert.Equal(1, p.GetProperty("thisWeek").GetProperty("activities").GetInt32());

        // Losing the base does not take the badge away.
        await a.CompleteAsync(await a.UploadAsync(place.Walk(DateTime.UtcNow.AddMinutes(-30), (0, 0), (400, 0), (400, 400), (0, 400), (0, 0))), _noon);
        Assert.Equal(1, Badge(await ProgressAsync(b), "first-base"));

        // The same outing again is rejected and earns nothing here either.
        var before = await GroupAsync(b);
        await b.CompleteAsync(await b.UploadAsync(place.Walk(DateTime.UtcNow.AddHours(-1), (0, 0), (400, 0))), _noon);
        Assert.Equal(before.ToString(), (await GroupAsync(b)).ToString());
        Assert.Equal(1, (await ProgressAsync(b)).GetProperty("totalActivities").GetInt32());
    }

    [DatabaseFact]
    public async Task Others_see_which_badges_were_earned_and_nothing_more()
    {
        var (a, b) = (await _api.JoinAsync(), await _api.JoinAsync());
        var url = $"/api/progress/badges/{a.Id}";
        Assert.Equal(0, (await b.GetAsync(url)).GetProperty("earned").GetArrayLength());

        await WalkAsync(a, 0, new Place(), 400, loop: true);
        var seen = await b.GetAsync(url);
        Assert.Equal(["first-walk", "first-base", "first-loop"], seen.GetProperty("earned").EnumerateArray().Select(k => k.GetString()!));
        Assert.Equal(["userId", "username", "earned"], seen.EnumerateObject().Select(p => p.Name));

        var own = (await ProgressAsync(a)).GetProperty("badges").EnumerateArray()
            .Where(x => x.GetProperty("value").GetDouble() >= x.GetProperty("target").GetDouble()).Select(x => x.GetProperty("key").GetString()!);
        Assert.Equal(own, seen.GetProperty("earned").EnumerateArray().Select(k => k.GetString()!));

        Assert.Equal(HttpStatusCode.NotFound, (await b.Http.GetAsync($"/api/progress/badges/{Guid.NewGuid()}")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.CreateClient().GetAsync(url)).StatusCode);
    }

    [DatabaseFact]
    public async Task Last_week_is_kept_apart_from_this_week()
    {
        var (a, place) = (await _api.JoinAsync(), new Place());
        var today = LocalDay.Of(DateTime.UtcNow, _noon);
        int sinceMonday = today.DayNumber - LocalDay.WeekOf(today).DayNumber;
        await WalkAsync(a, sinceMonday + 1, place, 500); // last Sunday
        await WalkAsync(a, 0, place, 300);

        var p = await ProgressAsync(a);
        Assert.InRange(p.GetProperty("lastWeek").GetProperty("days")[6].GetDouble(), 490, 510);
        Assert.InRange(p.GetProperty("thisWeek").GetProperty("days")[sinceMonday].GetDouble(), 290, 310);
        Assert.InRange(p.GetProperty("thisWeek").GetProperty("distanceMeters").GetDouble(), 290, 310);
        var group = await GroupAsync(a);
        Assert.InRange(group.GetProperty("lastWeek").GetProperty("points").GetInt32(), 49, 50); // too late for land
        Assert.Contains(group.GetProperty("entries").EnumerateArray(), e => e.GetProperty("userId").GetGuid() == a.Id);
    }

    [DatabaseFact]
    public async Task Groups_hold_at_most_thirty_even_when_everyone_finishes_at_once()
    {
        var players = await Task.WhenAll(Enumerable.Range(0, 35).Select(_ => _api.JoinAsync()));
        await Task.WhenAll(players.Select(p => WalkAsync(p, 0, new Place())));

        var groups = await Task.WhenAll(players.Select(GroupAsync));
        for (int i = 0; i < players.Length; i++)
        {
            var entries = groups[i].GetProperty("entries").EnumerateArray().ToList();
            Assert.InRange(entries.Count, 1, 30);
            var me = Assert.Single(entries, e => e.GetProperty("userId").GetGuid() == players[i].Id);
            Assert.Equal((await players[i].GetAsync("/api/auth/me")).GetProperty("totalPoints").GetInt32(), me.GetProperty("points").GetInt32());
            Assert.Equal(entries.Select(e => e.GetProperty("points").GetInt32()).OrderDescending(), entries.Select(e => e.GetProperty("points").GetInt32()));
            Assert.All(entries, e => Assert.Equal(
                1 + entries.Count(o => o.GetProperty("points").GetInt32() > e.GetProperty("points").GetInt32()), e.GetProperty("rank").GetInt32()));
        }
        Assert.True(groups.Select(g => string.Join(",", g.GetProperty("entries").EnumerateArray().Select(e => e.GetProperty("userId").GetGuid()).Order())).Distinct().Count() > 1);
    }

    [DatabaseFact]
    public async Task Progress_needs_a_sign_in_and_a_real_time_zone()
    {
        var a = await _api.JoinAsync();
        foreach (var path in new[] { "/api/progress", "/api/progress/weekly-group" })
        {
            Assert.Equal(HttpStatusCode.Unauthorized, (await _api.CreateClient().GetAsync(path)).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await a.Http.GetAsync(path + "?utcOffsetMinutes=99999")).StatusCode);
        }
    }
}
