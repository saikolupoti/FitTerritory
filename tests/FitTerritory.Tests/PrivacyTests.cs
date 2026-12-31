using System.Text.Json;
using FitTerritory.Application.Common;
using FitTerritory.Application.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using NetTopologySuite.Geometries;

namespace FitTerritory.Tests;

public class PrivateApiFactory : ApiFactory
{
    protected override Dictionary<string, string> Settings => new() { ["Territory:HiddenRadiusMeters"] = "200" };
}

public class PrivacyZoneTests
{
    private static PrivacyZones Zones(string secret = "a-test-secret-that-is-long-enough-123") => new(
        new GeoService(), Options.Create(new TerritorySettings()), Options.Create(new JwtSettings { Secret = secret }));

    [Fact]
    public void Zones_hide_the_place_without_pointing_at_it()
    {
        var geo = new GeoService();
        for (int i = 0; i < 200; i++)
        {
            var home = new Coordinate(Random.Shared.NextDouble() * 340 - 170, Random.Shared.NextDouble() * 120 - 60);
            var user = Guid.NewGuid();
            var zone = Zones().Around(user, new[] { home })[0];
            double Metres(Coordinate c) => geo.Haversine(home.Y, home.X, c.Y, c.X);

            Assert.InRange(zone.Coordinates.Min(Metres), 118, 162);
            Assert.InRange(zone.Coordinates.Max(Metres), 238, 282);
            Assert.InRange(Metres(zone.Centroid.Coordinate), 38, 82);
            Assert.True(zone.EqualsExact(Zones().Around(user, new[] { home })[0]));
            Assert.False(zone.EqualsExact(Zones("another-secret-that-is-long-enough-1").Around(user, new[] { home })[0]));
            Assert.False(zone.EqualsExact(Zones().Around(Guid.NewGuid(), new[] { home })[0]));
        }
    }

    [Fact]
    public void Only_long_gaps_add_zones()
    {
        var route = new[] { 0, 0.01, 0.011, 0.02, 0.2, 0.21 }.Select(x => new Coordinate(x, 0)).ToArray();
        Assert.Equal(2, Zones().Around(Guid.Empty, route).Count);
        Assert.Equal(2, Zones().Around(Guid.Empty, route, new[] { 2 }).Count); // 110 m
        Assert.Equal(4, Zones().Around(Guid.Empty, route, new[] { 2, 4 }).Count); // 20 km
    }
}

public class PrivacyTests : IClassFixture<PrivateApiFactory>
{
    private readonly PrivateApiFactory _api;
    public PrivacyTests(PrivateApiFactory api) => _api = api;
    private static DateTime Ago(double hours) => DateTime.UtcNow.AddHours(-hours);

    // Bases as another signed-in player sees them.
    private static async Task<JsonElement[]> SeenBy(Player viewer, Player owner) =>
        (await viewer.GetAsync($"/api/territories/player/{owner.Id}")).GetProperty("bases").EnumerateArray().ToArray();

    private static double MetresTo(JsonElement[] bases, (double Lat, double Lng) spot)
    {
        double k = Math.Cos(spot.Lat * Math.PI / 180);
        LinearRing Ring(JsonElement r) => new(r.EnumerateArray()
            .Select(c => new Coordinate((c[0].GetDouble() - spot.Lng) * 111_195 * k, (c[1].GetDouble() - spot.Lat) * 111_195)).ToArray());
        return bases.Min(b => new Polygon(Ring(b.GetProperty("boundary")),
            b.GetProperty("holes").EnumerateArray().Select(Ring).ToArray()).Distance(new Point(0, 0)));
    }

    [DatabaseFact]
    public async Task Start_and_finish_are_hidden_but_the_walk_still_counts()
    {
        var (a, viewer, place) = (await _api.JoinAsync(), await _api.JoinAsync(), new Place());
        var result = await a.WalkAsync(place, Ago(2), (0, 0), (1000, 0));

        Assert.InRange(result.GetProperty("distanceMeters").GetDouble(), 995, 1005);
        Assert.InRange(result.GetProperty("pointsEarned").GetInt32(), 199, 200);
        var seen = await SeenBy(viewer, a);
        Assert.Single(seen);
        Assert.True(MetresTo(seen, place.At(0, 0)) > 110);
        Assert.True(MetresTo(seen, place.At(1000, 0)) > 110);
        Assert.Equal(0, MetresTo(seen, place.At(500, 0)));
    }

    [DatabaseFact]
    public async Task A_loop_from_home_does_not_show_home()
    {
        var (a, place) = (await _api.JoinAsync(), new Place());
        await a.WalkAsync(place, Ago(2), (0, 0), (600, 0), (600, 600), (0, 600), (0, 0));
        var seen = await SeenBy(a, a);
        Assert.True(MetresTo(seen, place.At(0, 0)) > 110);
        Assert.Equal(0, MetresTo(seen, place.At(300, 300))); // the rest is still filled
    }

    [DatabaseFact]
    public async Task Passing_home_midway_leaves_a_base_on_each_side()
    {
        var (a, place) = (await _api.JoinAsync(), new Place());
        await a.WalkAsync(place, Ago(3), (0, 0), (800, 0), (0, 0), (-800, 0), (0, 0));
        var seen = await SeenBy(a, a);
        Assert.Equal(2, seen.Length);
        Assert.True(MetresTo(seen, place.At(0, 0)) > 110);
    }

    [DatabaseFact]
    public async Task Both_sides_of_a_paused_drive_are_hidden()
    {
        var (a, place) = (await _api.JoinAsync(), new Place());
        var points = place.Walk(Ago(3), (0, 0), (900, 0))
            .Concat(place.Walk(Ago(3).AddSeconds(2000), (15_000, 0), (15_900, 0)));
        await a.CompleteAsync(await a.UploadAsync(points), paused: 1300);
        var seen = await SeenBy(a, a);
        Assert.Equal(2, seen.Length);
        foreach (var x in new[] { 0, 900, 15_000, 15_900 })
            Assert.True(MetresTo(seen, place.At(x, 0)) > 110);
    }

    [DatabaseFact]
    public async Task A_short_walk_near_home_counts_but_claims_nothing()
    {
        var (a, place) = (await _api.JoinAsync(), new Place());
        var result = await a.WalkAsync(place, Ago(2), (0, 0), (130, 0), (0, 0));
        Assert.Equal("Completed", result.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, result.GetProperty("territory").ValueKind);
        Assert.InRange(result.GetProperty("pointsEarned").GetInt32(), 25, 26);
        Assert.Contains("keep your home private", result.GetProperty("note").GetString());
        Assert.Equal(200, (await a.GetAsync("/api/activities/rules")).GetProperty("hiddenRadiusMeters").GetDouble());
    }

    [DatabaseFact]
    public async Task Old_bases_are_trimmed_once_and_only_when_asked()
    {
        using var old = new ApiFactory(); // claims like the version before privacy zones
        var (a, tiny, rival, place) = (await old.JoinAsync(), await old.JoinAsync(), await old.JoinAsync(), new Place());
        await a.WalkAsync(place, Ago(5), (0, 0), (1000, 0));
        await tiny.WalkAsync(place, Ago(5), (0, 3000), (130, 3000), (0, 3000));
        // The rival takes a whole base: its former owner's home must not stay visible in it.
        await tiny.WalkAsync(place, Ago(4), (0, 6000), (900, 6000));
        await rival.WalkAsync(place, Ago(3), (-900, 6000), (1800, 6000));
        int points = (await a.GetAsync("/api/auth/me")).GetProperty("totalPoints").GetInt32();

        async Task<OldBaseReport> Run(bool apply)
        {
            using var scope = _api.Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<OldBasePrivacy>().RunAsync(apply);
        }

        var preview = await Run(false);
        Assert.True(preview.Smaller >= 2 && preview.Removed >= 1 && preview.AreaAfter < preview.AreaBefore);
        Assert.Equal(0, MetresTo(await SeenBy(rival, a), place.At(0, 0))); // nothing changed yet

        Assert.Equal(preview, await Run(true));
        var seen = await SeenBy(rival, a);
        Assert.True(MetresTo(seen, place.At(0, 0)) > 110 && MetresTo(seen, place.At(1000, 0)) > 110);
        Assert.Empty(await SeenBy(rival, tiny));
        var taken = await SeenBy(a, rival);
        foreach (var x in new[] { -900, 0, 900, 1800 })
            Assert.True(MetresTo(taken, place.At(x, 6000)) > 110);
        Assert.Equal(points, (await a.GetAsync("/api/auth/me")).GetProperty("totalPoints").GetInt32());
        Assert.Equal("BasesHidden", (await a.GetAsync("/api/notifications"))[0].GetProperty("type").GetString());

        var again = await Run(true);
        Assert.Equal((0, 0), (again.Smaller, again.Removed));
    }
}
