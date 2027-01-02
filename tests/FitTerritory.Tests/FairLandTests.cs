using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FitTerritory.Application.Interfaces;
using FitTerritory.Application.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FitTerritory.Tests;

// The same privacy distance as the live app.
public class LiveRulesFactory : ApiFactory
{
    protected override Dictionary<string, string> Settings => new() { ["Territory:HiddenRadiusMeters"] = "100" };
}

public class FairLandTests(ApiFactory api, LiveRulesFactory live) : IClassFixture<ApiFactory>, IClassFixture<LiveRulesFactory>
{
    private static DateTime Ago(double hours) => DateTime.UtcNow.AddHours(-hours);
    private static double Area(JsonElement bases) => bases.EnumerateArray().Sum(b => b.GetProperty("areaSqM").GetDouble());

    private static (double, double)[] Ring(double x, double y, double radius, int turns = 1, double from = 0, int way = 1) =>
        Enumerable.Range(0, 48 * turns + 1).Select(i => from + way * i / 24.0 * Math.PI)
            .Select(a => (x + radius * Math.Cos(a), y + radius * Math.Sin(a))).ToArray();

    private static async Task<JsonElement> RunAsync(Player p, Place place, DateTime start, params (double, double)[] corners) =>
        await p.CompleteAsync(await p.UploadAsync(place.Move(3.5, start, corners)));

    private static async Task<T> DbAsync<T>(ApiFactory factory, Func<IAppDbContext, IServiceProvider, Task<T>> work)
    {
        using var scope = factory.Services.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<IAppDbContext>(), scope.ServiceProvider);
    }

    [DatabaseFact]
    public async Task A_short_walk_from_home_wins_land_and_home_stays_hidden()
    {
        var (a, place) = (await live.JoinAsync(), new Place());
        var result = await a.WalkAsync(place, Ago(3), (0, 0), (400, 0));
        Assert.Equal("Created", result.GetProperty("territory").GetProperty("action").GetString());

        var b = await live.JoinAsync();
        var loop = await b.WalkAsync(place, Ago(3), [.. Ring(0, 5000, 160)]); // 1 km
        Assert.InRange(loop.GetProperty("territory").GetProperty("areaSqM").GetDouble(), 0.8 * Math.PI * 160 * 160, 1.2 * Math.PI * 160 * 160);
        var (lat, lng) = place.At(160, 5000);
        var nearest = (await b.GetAsync("/api/territories/mine")).EnumerateArray()
            .SelectMany(t => t.GetProperty("boundary").EnumerateArray())
            .Min(p => new GeoService().Haversine(lat, lng, p[1].GetDouble(), p[0].GetDouble()));
        Assert.InRange(nearest, 50, 142); // the hidden circle is moved a little, so its middle is not home
    }

    [DatabaseFact]
    public async Task Every_loop_in_a_walk_is_filled()
    {
        var (a, b, c, d, place) = (await api.JoinAsync(), await api.JoinAsync(), await api.JoinAsync(), await api.JoinAsync(), new Place());
        double full = Math.PI * 150 * 150;

        // A figure of 8.
        await a.WalkAsync(place, Ago(4), [.. Ring(-150, 0, 150), .. Ring(150, 0, 150, 1, Math.PI, -1)]);
        Assert.InRange(Area(await a.GetAsync("/api/territories/mine")), 2 * full, 2.5 * full);

        // To a park, around it, and on to somewhere else.
        await b.WalkAsync(place, Ago(4), [(-650, 4000), .. Ring(0, 4000, 150, 1, Math.PI), (-150, 4000), (-150, 4600)]);
        Assert.InRange(Area(await b.GetAsync("/api/territories/mine")), full + 20_000, full + 50_000);

        // Two rounds are the same land, once.
        await c.WalkAsync(place, Ago(4), [.. Ring(0, 8000, 150)]);
        await d.WalkAsync(place, Ago(4), [.. Ring(0, 12_000, 150, 2)]);
        Assert.Equal(Area(await c.GetAsync("/api/territories/mine")), Area(await d.GetAsync("/api/territories/mine")), full * 0.02);
    }

    [DatabaseFact]
    public async Task A_giant_loop_leaves_other_players_land_alone()
    {
        var (ravi, asha, place) = (await api.JoinAsync(), await api.JoinAsync(), new Place());
        await ravi.WalkAsync(place, Ago(9), [.. Ring(100, 100, 150)]);
        double before = Area(await ravi.GetAsync("/api/territories/mine"));

        var result = (await RunAsync(asha, place, Ago(6), [.. Ring(0, 0, 900)])).GetProperty("territory"); // 2.5 km²
        Assert.Equal("Created", result.GetProperty("action").GetString());
        Assert.Equal(ravi.Name, result.GetProperty("keptOwnerUsername").GetString());
        Assert.Equal(1, result.GetProperty("keptOwners").GetInt32());
        Assert.Equal(before, Area(await ravi.GetAsync("/api/territories/mine")), 1);
        Assert.InRange(result.GetProperty("areaSqM").GetDouble(), Math.PI * 900 * 900 - before - 20_000, Math.PI * 930 * 930 - before);
        Assert.Empty((await ravi.GetAsync("/api/notifications")).EnumerateArray());

        // Someone can still win a circle inside the giant loop, and Ravi's base with a normal loop.
        var meera = await api.JoinAsync();
        await meera.WalkAsync(place, Ago(3), [.. Ring(-400, -400, 150)]);
        Assert.InRange(Area(await meera.GetAsync("/api/territories/mine")), Math.PI * 150 * 150, Math.PI * 170 * 170);
        var won = (await meera.WalkAsync(place, Ago(1.5), [.. Ring(100, 100, 190)])).GetProperty("territory");
        Assert.Equal("Captured", won.GetProperty("action").GetString());
        Assert.Empty((await ravi.GetAsync("/api/territories/mine")).EnumerateArray());
    }

    [DatabaseFact]
    public async Task A_giant_loop_through_a_base_takes_only_the_strip()
    {
        var (ravi, asha, place) = (await api.JoinAsync(), await api.JoinAsync(), new Place());
        await ravi.WalkAsync(place, Ago(9), [.. Ring(900, 0, 150)]);
        double before = Area(await ravi.GetAsync("/api/territories/mine"));
        var result = (await RunAsync(asha, place, Ago(6), [.. Ring(0, 0, 900, 1, 1)])).GetProperty("territory");
        Assert.Equal("Captured", result.GetProperty("action").GetString());
        double lost = before - Area(await ravi.GetAsync("/api/territories/mine"));
        Assert.InRange(lost, 300 * 25, 335 * 35); // about 30 m wide
        Assert.Equal(2, (await ravi.GetAsync("/api/territories/mine")).GetArrayLength());
    }

    [DatabaseFact]
    public async Task Just_under_the_limit_a_loop_takes_everything_inside()
    {
        var (ravi, asha, place) = (await api.JoinAsync(), await api.JoinAsync(), new Place());
        await ravi.WalkAsync(place, Ago(9), [.. Ring(100, 100, 150)]);
        var result = (await RunAsync(asha, place, Ago(6), [.. Ring(0, 0, 780)])).GetProperty("territory"); // 1.9 km²
        Assert.Equal("Captured", result.GetProperty("action").GetString());
        Assert.Equal(JsonValueKind.Null, result.GetProperty("keptOwnerUsername").ValueKind);
        Assert.Empty((await ravi.GetAsync("/api/territories/mine")).EnumerateArray());
    }

    [DatabaseFact]
    public async Task Walks_before_and_after_a_ride_both_win_land_but_not_the_ride()
    {
        var (a, place, start) = (await api.JoinAsync(), new Place(), Ago(3));
        var points = place.Walk(start, (0, 0), (500, 0)).Concat(place.Move(7, start.AddSeconds(362), (507, 0), (3000, 0)))
            .Concat(place.Walk(start.AddSeconds(725), (3007, 0), (3400, 0)));
        var result = await a.CompleteAsync(await a.UploadAsync(points));
        Assert.InRange(result.GetProperty("distanceMeters").GetDouble(), 870, 920);
        Assert.InRange(result.GetProperty("durationSeconds").GetInt32(), 600, 680);
        Assert.Equal(1, result.GetProperty("routeBreaks").GetArrayLength());
        Assert.Contains("wasn't counted", result.GetProperty("note").GetString());
        var mine = await a.GetAsync("/api/territories/mine");
        Assert.Equal(2, mine.GetArrayLength());
        Assert.InRange(Area(mine), 900 * 27, 900 * 35);
    }

    [DatabaseFact]
    public async Task Riding_back_to_the_start_does_not_close_a_loop()
    {
        var (a, place, start) = (await api.JoinAsync(), new Place(), Ago(3));
        var points = place.Walk(start, (0, 0), (600, 0), (600, 500)).Concat(place.Move(7, start.AddSeconds(790), (595, 500), (0, 20)));
        var result = await a.CompleteAsync(await a.UploadAsync(points));
        Assert.False(result.GetProperty("isClosedRoute").GetBoolean());
        Assert.InRange(Area(await a.GetAsync("/api/territories/mine")), 20_000, 45_000);
    }

    [DatabaseFact]
    public async Task A_day_counts_for_the_streak_after_250_metres_in_all()
    {
        var (a, place) = (await api.JoinAsync(), new Place());
        int noon = (int)Math.Round((12 - DateTime.UtcNow.TimeOfDay.TotalHours) * 60); // it is midday for this player
        async Task<int> Walk(double hours, double metres) =>
            (await a.CompleteAsync(await a.UploadAsync(place.Walk(Ago(hours), (0, 0), (metres, 0))), noon)).GetProperty("streakCount").GetInt32();
        Assert.Equal(0, await Walk(3, 150));
        Assert.Equal(1, await Walk(2, 120));
        Assert.Equal(1, await Walk(1, 400));
        var streak = (await a.GetAsync($"/api/auth/me?utcOffsetMinutes={noon}")).GetProperty("streak");
        Assert.Equal("safe", streak.GetProperty("state").GetString());
        Assert.Equal(250, streak.GetProperty("dailyMeters").GetDouble());
    }

    [DatabaseFact]
    public async Task A_walk_that_arrives_after_a_day_earns_points_but_no_land()
    {
        var (a, place) = (await api.JoinAsync(), new Place());
        var late = await a.WalkAsync(place, Ago(26), [.. Ring(0, 0, 150)]);
        Assert.Equal(JsonValueKind.Null, late.GetProperty("territory").ValueKind);
        Assert.InRange(late.GetProperty("pointsEarned").GetInt32(), 92, 95); // no loop bonus either
        Assert.Contains("more than 24 hours", late.GetProperty("note").GetString());
        var fine = await a.WalkAsync(place, Ago(23), [.. Ring(0, 0, 150)]);
        Assert.Equal("Created", fine.GetProperty("territory").GetProperty("action").GetString());
    }

    [DatabaseFact]
    public async Task Land_fades_then_is_free_and_a_walk_keeps_it()
    {
        var (gone, back, place) = (await api.JoinAsync(), await api.JoinAsync(), new Place());
        await gone.WalkAsync(place, Ago(3), (0, 0), (600, 0));
        await back.WalkAsync(place, Ago(3), (0, 2000), (600, 2000));
        Task Look(double days) => DbAsync(api, (_, services) => services.GetRequiredService<LandFade>().RunAsync(DateTime.UtcNow.AddDays(days)));
        async Task Age(params Player[] players)
        {
            var ids = players.Select(p => p.Id).ToArray();
            await DbAsync(api, (db, _) => db.Activities.Where(a => ids.Contains(a.UserId))
                .ExecuteUpdateAsync(s => s.SetProperty(a => a.EndTime, a => a.EndTime!.Value.AddDays(-46)).SetProperty(a => a.StartTime, a => a.StartTime.AddDays(-46))));
        }

        await Look(0);
        Assert.False((await gone.GetAsync("/api/territories/mine"))[0].GetProperty("fading").GetBoolean());
        await Age(gone, back);
        await Look(0);
        await Look(0); // told only once
        foreach (var p in new[] { gone, back })
        {
            Assert.True((await p.GetAsync("/api/territories/mine"))[0].GetProperty("fading").GetBoolean());
            Assert.Equal("LandFading", Assert.Single((await p.GetAsync("/api/notifications")).EnumerateArray()).GetProperty("type").GetString());
            Assert.Equal(15, ((await p.GetAsync("/api/auth/me")).GetProperty("landFreeOn").GetDateTime() - DateTime.UtcNow).TotalDays, 0.1);
        }

        await back.WalkAsync(place, Ago(1), (5000, 0), (5100, 0)); // any walk, anywhere
        Assert.False((await back.GetAsync("/api/territories/mine"))[0].GetProperty("fading").GetBoolean());
        Assert.Equal(JsonValueKind.Null, (await back.GetAsync("/api/auth/me")).GetProperty("landFreeOn").ValueKind);

        await DbAsync(api, (db, _) => db.Users.Where(u => u.Id == gone.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.LandFadingSince, DateTime.UtcNow.AddDays(-14.9))));
        await Look(0);
        Assert.Single((await gone.GetAsync("/api/territories/mine")).EnumerateArray());
        await DbAsync(api, (db, _) => db.Users.Where(u => u.Id == gone.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.LandFadingSince, DateTime.UtcNow.AddDays(-15.1))));
        await Look(0);
        Assert.Empty((await gone.GetAsync("/api/territories/mine")).EnumerateArray());
        Assert.Single((await back.GetAsync("/api/territories/mine")).EnumerateArray());
        Assert.Equal("LandFreed", (await gone.GetAsync("/api/notifications"))[0].GetProperty("type").GetString());

        // Free for anyone, as new land.
        Assert.Equal("Created", (await back.WalkAsync(place, Ago(0.5), (0, 0), (600, 0))).GetProperty("territory").GetProperty("action").GetString());
    }

    [DatabaseFact]
    public async Task Rude_names_are_refused_for_land_and_players()
    {
        var (a, place) = (await api.JoinAsync(), new Place());
        await a.WalkAsync(place, Ago(1), (0, 0), (600, 0));
        var id = (await a.GetAsync("/api/territories/mine"))[0].GetProperty("id").GetGuid();
        async Task Refused(Task<HttpResponseMessage> request)
        {
            var response = await request;
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains("not allowed", await response.Content.ReadAsStringAsync());
        }
        await Refused(a.Http.PutAsJsonAsync($"/api/territories/{id}/name", new { name = "Sh1t Park" }));
        await Refused(a.Http.PutAsJsonAsync("/api/auth/profile", new { username = "fuck you" }));
        await Refused(api.CreateClient().PostAsJsonAsync("/api/auth/register", new { username = "chutiya", email = $"{Guid.NewGuid():N}@example.com", password = "correct-horse" }));

        // A name from before this rule does not stop someone changing their city.
        await DbAsync(api, (db, _) => db.Users.Where(u => u.Id == a.Id).ExecuteUpdateAsync(s => s.SetProperty(u => u.Username, "shit")));
        (await a.Http.PutAsJsonAsync("/api/auth/profile", new { username = "shit", city = "Pune" })).EnsureSuccessStatusCode();
    }

    [DatabaseFact]
    public async Task Changing_the_password_signs_out_other_phones_only()
    {
        var a = await api.JoinAsync();
        var email = $"{a.Name}@example.com";
        var other = api.CreateClient();
        var login = await (await other.PostAsJsonAsync("/api/auth/login", new { email, password = "correct-horse" })).Content.ReadFromJsonAsync<JsonElement>();
        other.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.GetProperty("token").GetString());
        Task<HttpResponseMessage> Change(string current, string password) => a.Http.PostAsJsonAsync("/api/auth/password", new { current, password });

        Assert.Equal(HttpStatusCode.BadRequest, (await Change("wrong-horse", "new-battery")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Change("correct-horse", "short")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Change("correct-horse", "correct-horse")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await other.GetAsync("/api/auth/me")).StatusCode); // nothing changed yet

        var changed = await (await Change("correct-horse", "new-battery")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(HttpStatusCode.Unauthorized, (await other.GetAsync("/api/auth/me")).StatusCode);
        a.Http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", changed.GetProperty("token").GetString());
        Assert.Equal(HttpStatusCode.OK, (await a.Http.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await other.PostAsJsonAsync("/api/auth/login", new { email, password = "correct-horse" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await other.PostAsJsonAsync("/api/auth/login", new { email, password = "new-battery" })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().PostAsJsonAsync("/api/auth/password", new { current = "x", password = "y" })).StatusCode);
    }
}
