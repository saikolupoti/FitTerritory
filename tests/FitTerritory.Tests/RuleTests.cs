using FitTerritory.Application.Common;
using FitTerritory.Application.Services;
using FitTerritory.Domain.Entities;

namespace FitTerritory.Tests;

// Pure game rules: no database or server needed.
public class RuleTests
{
    private static readonly DateTime Start = new(2026, 1, 1, 6, 0, 0, DateTimeKind.Utc);

    // Points every 2 s along a line; Longitude holds metres so distance is exact.
    private static List<ActivityPoint> Route(params (int Seconds, double Speed)[] legs)
    {
        double t = 0, x = 0;
        var points = new List<ActivityPoint> { new() { RecordedAt = Start } };
        foreach (var (seconds, speed) in legs)
            for (int s = 0; s < seconds; s += 2)
            {
                t += 2; x += 2 * speed;
                points.Add(new ActivityPoint { RecordedAt = Start.AddSeconds(t), Longitude = x });
            }
        return points;
    }

    private static (double Kept, double Trimmed) Trim(List<ActivityPoint> points)
    {
        var (kept, breaks) = VehicleTrimmer.KeepFoot(points, new ActivitySettings(),
            (a, b) => Math.Abs(b.Longitude - a.Longitude), out var trimmed);
        return (RouteGaps.Split(kept, breaks).Sum(p => p[^1].Longitude - p[0].Longitude), trimmed);
    }

    [Fact]
    public void Walking_and_running_are_kept_whole()
    {
        var (kept, trimmed) = Trim(Route((600, 1.2), (300, 4)));
        Assert.Equal(720 + 1200, kept, 6);
        Assert.Equal(0, trimmed);
    }

    [Fact]
    public void A_short_sprint_is_forgiven()
    {
        Assert.Equal(0, Trim(Route((600, 1.2), (28, 7.5), (600, 1.2))).Trimmed);
    }

    [Theory]
    [InlineData(15, 1800, 0, 0)]   // a good runner
    [InlineData(19.5, 1800, 0, 0)] // a champion
    [InlineData(15, 900, 24, 40)]  // a runner who sprints in the middle
    [InlineData(5, 900, 22, 60)]   // a minute and no more
    public void Fast_runners_keep_everything(double kmh, int seconds, double sprintKmh, int sprintSeconds)
    {
        var route = Route((seconds, kmh / 3.6), (sprintSeconds, sprintKmh / 3.6), (seconds, kmh / 3.6));
        Assert.Equal(0, Trim(route).Trimmed);
        Assert.Equal(0, Trim(Route((seconds, kmh / 3.6), (sprintSeconds, sprintKmh / 3.6))).Trimmed); // sprint finish
    }

    [Fact]
    public void A_slow_ride_is_cut_without_touching_the_walk()
    {
        var (kept, trimmed) = Trim(Route((600, 1.4), (300, 21 / 3.6)));
        Assert.InRange(kept, 838, 842);
        Assert.InRange(trimmed, 1745, 1755);
    }

    // GPS wanders, so a fast runner's measured speed goes up and down.
    [Fact]
    public void Noisy_gps_does_not_turn_a_fast_runner_into_a_rider()
    {
        for (int seed = 0; seed < 60; seed++)
        {
            var random = new Random(seed);
            double wander = 0;
            double Noise() => Math.Sqrt(-2 * Math.Log(1 - random.NextDouble())) * Math.Cos(2 * Math.PI * random.NextDouble());
            var points = Route((1800, 17 / 3.6));
            foreach (var p in points) p.Longitude += wander = 0.95 * wander + 1.5 * Noise(); // about 5 m off
            Assert.Equal(0, Trim(points).Trimmed);
        }
    }

    [Theory]
    [InlineData(600, 0)]     // walk, then ride home
    [InlineData(0, 1800)]    // ride, then walk
    [InlineData(600, 1800)]  // walk, ride, walk
    public void A_ride_anywhere_is_dropped_and_every_walk_kept(int before, int after)
    {
        var (kept, trimmed) = Trim(Route((before, 1.2), (200, 10), (after, 1.2)));
        double walked = (before + after) * 1.2;
        Assert.InRange(kept, walked - 2, walked + 1);
        Assert.True(trimmed >= 2000);
    }

    // A bike slows down at crossings and hills. Those parts are not walks.
    [Fact]
    public void Slow_parts_of_a_ride_do_not_count_as_extra_walks()
    {
        var (kept, _) = Trim(Route((600, 1.4), (120, 7), (90, 4.5), (120, 7), (20, 1), (120, 7), (300, 1.3)));
        Assert.InRange(kept, 600 * 1.4 + 300 * 1.3 - 4, 600 * 1.4 + 300 * 1.3 + 4);
    }

    [Theory]
    [InlineData("Lake Kingdom"), InlineData("Nigam Fort"), InlineData("Fukuoka"), InlineData("Kutti Park"), InlineData("Scunthorpe")]
    [InlineData("Dickson"), InlineData("Assam Hills"), InlineData("Sussex"), InlineData("Cockburn"), InlineData("Shitake"), InlineData("Munda")]
    [InlineData("హైదరాబాద్"), InlineData("Aaditya"), InlineData("Classic Grass"), InlineData("Essex 2"), InlineData("Gandhi Nagar"), InlineData("Player 455"), InlineData("A55 Road"), InlineData("J K S H Park")]
    public void Honest_names_are_allowed(string name) => Assert.False(NameFilter.IsRude(name));

    [Theory]
    [InlineData("fuck Park"), InlineData("FuCk"), InlineData("sh1t"), InlineData("shiiiit"), InlineData("s h i t"), InlineData("motherfucker")]
    [InlineData("f.u.c.k"), InlineData("B!tch"), InlineData("chutiya"), InlineData("madarchod 2"), InlineData("fück"), InlineData("lanja"), InlineData("shit123"), InlineData("Shit!")]
    public void Rude_names_are_refused(string name) => Assert.True(NameFilter.IsRude(name));

    [Fact]
    public void A_ride_hidden_in_a_gps_gap_is_not_counted_but_keeps_both_walks()
    {
        // Walk 360 m, drive 3 km with GPS off, walk 240 m.
        var points = Route((300, 1.2));
        points.AddRange(Route((200, 1.2)).Select(p => new ActivityPoint
        {
            RecordedAt = p.RecordedAt.AddSeconds(600), Longitude = p.Longitude + 3360 // 10 m/s
        }));
        double Metres(ActivityPoint a, ActivityPoint b) => Math.Abs(b.Longitude - a.Longitude);

        Assert.Equal(0, Trim(points).Trimmed);
        var breaks = RouteGaps.Find(points, new ActivitySettings(), Metres);
        var parts = RouteGaps.Split(points, breaks);
        Assert.Equal(new[] { 360.0, 240.0 }, parts.Select(p => Math.Round(Metres(p[0], p[^1]))));
    }

    [Fact]
    public void A_recorded_ride_is_still_dropped_when_gps_also_cut_out_during_it()
    {
        var points = Route((600, 1.4), (40, 12)); // walk 840 m, then 40 s of a recorded ride...
        double t = 640, x = points[^1].Longitude + 1200;
        t += 100; // ...100 silent seconds in it...
        for (int s = 0; s <= 40; s += 2) // ...and 40 more recorded seconds
            points.Add(new ActivityPoint { RecordedAt = Start.AddSeconds(t + s), Longitude = x + 12 * s });
        Assert.InRange(Trim(points).Kept, 700, 1000);
    }

    [Fact]
    public void Streak_counts_local_days_and_expires()
    {
        const int india = 330;
        int streak = 0;
        DateOnly? last = null, rest = null;
        foreach (var utc in new[] { "2026-12-07T00:30Z", "2026-12-07T23:30Z", "2026-12-09T00:30Z" }) // 6:00, 5:00, 6:00 IST
            (streak, last, rest) = LocalDay.Advance(streak, last, rest,
                LocalDay.Of(DateTimeOffset.Parse(utc).UtcDateTime, india));
        Assert.Equal(3, streak);

        var day = last!.Value;
        Assert.Equal((3, day, null), LocalDay.Advance(3, day, null, day));             // same day
        Assert.Equal((3, day, null), LocalDay.Advance(3, day, null, day.AddDays(-2))); // late upload
        Assert.Equal(1, LocalDay.Advance(3, day, null, day.AddDays(3)).Streak);        // missed two days
        Assert.Equal(3, LocalDay.Current(3, day, null, day.AddDays(1)));
        Assert.Equal(0, LocalDay.Current(3, day, null, day.AddDays(3)));
    }

    [Fact]
    public void Unsafe_signing_keys_are_refused()
    {
        void Check(string secret, bool dev) => new JwtSettings { Secret = secret }.EnsureSecure(dev);
        var published = "dev-only-super-secret-key-change-me-min-32-chars-long-0123456789";
        Assert.Throws<InvalidOperationException>(() => Check("", true));
        Assert.Throws<InvalidOperationException>(() => Check("short", false));
        Assert.Throws<InvalidOperationException>(() => Check(published, false));
        Check(published, true);
        Check(new string('x', 32), false);
    }

    [Fact]
    public void Difference_returns_every_piece_largest_first()
    {
        var geo = new GeoService();
        var reader = new NetTopologySuite.IO.WKTReader();
        var strip = reader.Read("POLYGON((0 0, 10 0, 10 1, 0 1, 0 0))");
        var cut = reader.Read("POLYGON((6 -1, 7 -1, 7 2, 6 2, 6 -1))");
        Assert.Equal(new[] { 6d, 3d }, geo.DifferenceParts(strip, cut).Select(p => p.Area));
        Assert.Empty(geo.DifferenceParts(strip, strip));
    }
}
