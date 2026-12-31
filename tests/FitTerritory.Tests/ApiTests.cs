using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace FitTerritory.Tests;

public class ApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _api;
    private static DateTime Ago(double hours) => DateTime.UtcNow.AddHours(-hours);

    public ApiTests(ApiFactory api) => _api = api;

    private static double Area(JsonElement bases) =>
        bases.EnumerateArray().Sum(b => b.GetProperty("areaSqM").GetDouble());

    [DatabaseFact]
    public async Task Open_walk_claims_a_base_and_points()
    {
        var a = await _api.JoinAsync();
        var result = await a.WalkAsync(new Place(), Ago(2), (0, 0), (400, 0));

        Assert.Equal("Completed", result.GetProperty("status").GetString());
        Assert.InRange(result.GetProperty("pointsEarned").GetInt32(), 139, 140); // 40 distance + 100 base
        Assert.Equal("Created", result.GetProperty("territory").GetProperty("action").GetString());
        var me = await a.GetAsync("/api/auth/me");
        Assert.Equal(result.GetProperty("pointsEarned").GetInt32(), me.GetProperty("totalPoints").GetInt32());
        Assert.Equal("Testville", me.GetProperty("city").GetString()); // filled in when unset
    }

    [DatabaseFact]
    public async Task Crossing_a_base_splits_it_without_losing_the_owners_ground()
    {
        var (a, b, place) = (await _api.JoinAsync(), await _api.JoinAsync("Chosen"), new Place());
        await a.WalkAsync(place, Ago(3), (0, 0), (400, 0));
        double before = Area(await a.GetAsync("/api/territories/mine"));

        var result = await b.WalkAsync(place, Ago(2), (150, -200), (150, 200));

        var remaining = await a.GetAsync("/api/territories/mine");
        Assert.Equal(2, remaining.GetArrayLength());
        Assert.InRange(before - Area(remaining), 700, 1100); // only the ~30 m x 30 m crossing

        var territory = result.GetProperty("territory");
        Assert.Equal("Captured", territory.GetProperty("action").GetString());
        Assert.Equal(a.Name, territory.GetProperty("previousOwnerUsername").GetString());
        var history = await b.GetAsync($"/api/territories/{territory.GetProperty("territoryId").GetGuid()}/history");
        Assert.Equal(a.Name, history[0].GetProperty("previousOwnerUsername").GetString());
        Assert.InRange(history[0].GetProperty("overlapPercentage").GetDouble(), 5, 12);

        Assert.Equal("BasePartiallyCaptured",
            (await a.GetAsync("/api/notifications"))[0].GetProperty("type").GetString());
        Assert.Equal("Chosen", (await b.GetAsync("/api/auth/me")).GetProperty("city").GetString());
    }

    [DatabaseFact]
    public async Task Retracing_a_whole_base_captures_it()
    {
        var (a, b, place) = (await _api.JoinAsync(), await _api.JoinAsync(), new Place());
        await a.WalkAsync(place, Ago(3), (0, 0), (400, 0));
        await b.WalkAsync(place, Ago(2), (0, 0), (400, 0));

        Assert.Equal(0, (await a.GetAsync("/api/territories/mine")).GetArrayLength());
        Assert.Equal(1, (await b.GetAsync("/api/territories/mine")).GetArrayLength());
    }

    [DatabaseFact]
    public async Task Capturing_the_middle_leaves_a_hole()
    {
        var (a, b, place) = (await _api.JoinAsync(), await _api.JoinAsync(), new Place());
        await a.WalkAsync(place, Ago(5), (0, 0), (400, 0), (400, 400), (0, 400), (0, 0));
        await b.WalkAsync(place, Ago(2), (150, 150), (250, 150), (250, 250), (150, 250), (150, 150));

        var mine = await a.GetAsync("/api/territories/mine");
        Assert.Equal(1, mine.GetArrayLength());
        Assert.Equal(1, mine[0].GetProperty("holes").GetArrayLength());
    }

    [DatabaseFact]
    public async Task Resubmitting_the_same_outing_earns_nothing()
    {
        var (a, place, start) = (await _api.JoinAsync("Dupe" + Guid.NewGuid()), new Place(), Ago(2));
        var first = await a.WalkAsync(place, start, (0, 0), (1000, 0));
        var again = await a.WalkAsync(place, start, (0, 0), (1000, 0));

        Assert.Equal("Rejected", again.GetProperty("status").GetString());
        Assert.Contains("overlaps", again.GetProperty("rejectReason").GetString());
        Assert.Equal(first.GetProperty("pointsEarned").GetInt32(),
            (await a.GetAsync("/api/auth/me")).GetProperty("totalPoints").GetInt32());
        // The rejected copy keeps its distance on record but must not be ranked.
        var board = await a.GetAsync("/api/leaderboard?metric=distance&scope=city");
        Assert.InRange(board.GetProperty("entries")[0].GetProperty("value").GetDouble(), 0.99, 1.01);
    }

    [DatabaseFact]
    public async Task Parallel_completion_retries_award_once()
    {
        var a = await _api.JoinAsync();
        var id = await a.UploadAsync(new Place().Walk(Ago(2), (0, 0), (400, 0)));
        var results = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => a.CompleteAsync(id)));

        Assert.Single(results, r => !r.GetProperty("isReplay").GetBoolean());
        Assert.Equal(results[0].GetProperty("pointsEarned").GetInt32(),
            (await a.GetAsync("/api/auth/me")).GetProperty("totalPoints").GetInt32());
    }

    [DatabaseFact]
    public async Task Parallel_rivals_never_own_the_same_ground()
    {
        var place = new Place();
        var players = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => _api.JoinAsync()));
        await Task.WhenAll(players.Select(p => p.WalkAsync(place, Ago(2), (0, 0), (400, 0))));

        var owned = await Task.WhenAll(players.Select(p => p.GetAsync("/api/territories/mine")));
        Assert.Equal(1, owned.Sum(o => o.GetArrayLength()));
    }

    [DatabaseFact]
    public async Task Streak_follows_the_local_day()
    {
        const int india = 330;
        var (a, place) = (await _api.JoinAsync(), new Place());
        var today = DateTime.UtcNow.AddMinutes(india).Date;
        var streaks = new List<int>();
        foreach (var (daysAgo, hour) in new[] { (3, 6), (2, 5), (1, 6) })
        {
            var start = DateTime.SpecifyKind(today.AddDays(-daysAgo).AddHours(hour).AddMinutes(-india), DateTimeKind.Utc);
            var id = await a.UploadAsync(place.Walk(start, (0, 0), (300, 0)));
            streaks.Add((await a.CompleteAsync(id, india)).GetProperty("streakCount").GetInt32());
        }
        Assert.Equal(new[] { 1, 2, 3 }, streaks);
        Assert.Equal(3, (await a.GetAsync($"/api/auth/me?utcOffsetMinutes={india}")).GetProperty("streakCount").GetInt32());
    }

    [DatabaseFact]
    public async Task City_board_is_case_insensitive_and_empty_without_a_city()
    {
        var town = "Town" + Guid.NewGuid().ToString("N");
        var (a, b, none) = (await _api.JoinAsync(town), await _api.JoinAsync(town.ToUpperInvariant()), await _api.JoinAsync());

        foreach (var metric in new[] { "points", "distance", "bases" })
            Assert.Equal(2, (await a.GetAsync($"/api/leaderboard?metric={metric}&scope=city")).GetProperty("entries").GetArrayLength());
        var board = await none.GetAsync("/api/leaderboard?scope=city");
        Assert.Equal("city", board.GetProperty("scope").GetString());
        Assert.Equal(0, board.GetProperty("entries").GetArrayLength());
        Assert.NotNull(b);
    }

    [DatabaseFact]
    public async Task Nearby_returns_only_bases_within_the_radius_nearest_first()
    {
        var (a, b, place) = (await _api.JoinAsync(), await _api.JoinAsync(), new Place());
        await a.WalkAsync(place, Ago(2), (0, 0), (300, 0));
        await b.WalkAsync(place, Ago(2), (0, 2000), (300, 2000));
        var near = (await a.GetAsync("/api/territories/mine"))[0];
        FormattableString at = $"lat={near.GetProperty("centerLat").GetDouble()}&lng={near.GetProperty("centerLng").GetDouble()}";
        async Task<Guid[]> Owners(int radius) =>
            (await a.GetAsync($"/api/territories/nearby?{FormattableString.Invariant(at)}&radius={radius}"))
                .EnumerateArray().Select(t => t.GetProperty("ownerUserId").GetGuid()).ToArray();

        Assert.Equal(new[] { a.Id }, await Owners(1000));
        Assert.Equal(new[] { a.Id, b.Id }, await Owners(3000));
    }

    [DatabaseFact]
    public async Task Player_map_shows_only_that_players_current_bases()
    {
        var (a, b, none) = (await _api.JoinAsync(), await _api.JoinAsync(), await _api.JoinAsync());
        var place = new Place();
        await a.WalkAsync(place, Ago(5), (0, 0), (300, 0));
        await a.WalkAsync(place, Ago(4), (0, 30_000), (300, 30_000)); // too far for a nearby search
        await b.WalkAsync(place, Ago(2), (0, 400), (300, 400));

        var seen = await b.GetAsync($"/api/territories/player/{a.Id}");
        Assert.Equal(a.Name, seen.GetProperty("username").GetString());
        var bases = seen.GetProperty("bases").EnumerateArray().ToArray();
        Assert.Equal(2, bases.Length);
        Assert.All(bases, t => Assert.Equal(a.Id, t.GetProperty("ownerUserId").GetGuid()));
        Assert.True(bases[0].GetProperty("capturedAt").GetDateTime() > bases[1].GetProperty("capturedAt").GetDateTime());

        var empty = await b.GetAsync($"/api/territories/player/{none.Id}");
        Assert.Equal(0, empty.GetProperty("bases").GetArrayLength());
        var missing = $"/api/territories/player/{Guid.NewGuid()}";
        Assert.Equal(System.Net.HttpStatusCode.NotFound, (await a.Http.GetAsync(missing)).StatusCode);
        using var signedOut = _api.CreateClient();
        Assert.Equal(System.Net.HttpStatusCode.Unauthorized,
            (await signedOut.GetAsync($"/api/territories/player/{a.Id}")).StatusCode);
    }

    [DatabaseFact]
    public async Task Distance_board_totals_every_walk_and_lists_people_without_one()
    {
        var town = "Town" + Guid.NewGuid().ToString("N");
        var (none, one, two) = (await _api.JoinAsync(town), await _api.JoinAsync(town), await _api.JoinAsync(town));
        await one.WalkAsync(new Place(), Ago(2), (0, 0), (1000, 0));
        await two.WalkAsync(new Place(), Ago(4), (0, 0), (1000, 0));
        await two.WalkAsync(new Place(), Ago(2), (0, 0), (500, 0));

        var rows = (await one.GetAsync("/api/leaderboard?metric=distance&scope=city"))
            .GetProperty("entries").EnumerateArray().ToArray();
        Assert.Equal(new[] { two.Id, one.Id, none.Id }, rows.Select(r => r.GetProperty("userId").GetGuid()));
        Assert.Equal(new[] { 1.5, 1.0, 0.0 }, rows.Select(r => Math.Round(r.GetProperty("value").GetDouble(), 1)));
    }

    [DatabaseFact]
    public async Task Responses_are_compressed_when_the_browser_supports_it()
    {
        var a = await _api.JoinAsync();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/auth/me");
        request.Headers.AcceptEncoding.ParseAdd("br");
        var response = await a.Http.SendAsync(request);
        Assert.Equal(new[] { "br" }, response.Content.Headers.ContentEncoding);
    }

    [DatabaseFact]
    public async Task A_gps_gap_is_not_counted_joined_or_claimed()
    {
        var a = await _api.JoinAsync();
        var place = new Place();
        // 400 m east, five silent minutes covering 300 m, then 200 m more.
        var points = place.Walk(Ago(2), (0, 0), (400, 0))
            .Concat(place.Walk(Ago(2).AddSeconds(600), (700, 0), (900, 0)));
        var result = await a.CompleteAsync(await a.UploadAsync(points));

        Assert.Equal("Completed", result.GetProperty("status").GetString());
        Assert.InRange(result.GetProperty("distanceMeters").GetDouble(), 590, 610);
        int at = Assert.Single(result.GetProperty("routeBreaks").EnumerateArray()).GetInt32();
        Assert.InRange(at, 1, result.GetProperty("route").GetArrayLength() - 1);
        Assert.Contains("GPS was paused or lost", result.GetProperty("note").GetString());
        // Only the 400 m x 30 m ribbon: 200 m is too short to claim by itself.
        Assert.InRange(result.GetProperty("territory").GetProperty("areaSqM").GetDouble(), 11_000, 13_500);

        var saved = (await a.GetAsync("/api/activities/mine"))[0];
        Assert.Equal(at, saved.GetProperty("routeBreaks")[0].GetInt32());
    }

    [DatabaseFact]
    public async Task Two_walks_joined_by_a_paused_drive_each_claim_a_base()
    {
        var (rival, a) = (await _api.JoinAsync(), await _api.JoinAsync());
        var place = new Place();
        await rival.WalkAsync(place, Ago(5), (15_200, -200), (15_200, 200));
        var points = place.Walk(Ago(2), (0, 0), (500, 0))
            .Concat(place.Walk(Ago(2).AddSeconds(1500), (15_000, 0), (15_400, 0)));
        var result = await a.CompleteAsync(await a.UploadAsync(points), paused: 1100);

        Assert.InRange(result.GetProperty("distanceMeters").GetDouble(), 890, 910);
        var bases = (await a.GetAsync("/api/territories/mine")).EnumerateArray().ToArray();
        Assert.Equal(2, bases.Length);
        Assert.Equal(2, bases.Select(b => b.GetProperty("name").GetString()).Distinct().Count());
        Assert.InRange(result.GetProperty("pointsEarned").GetInt32(), 339, 340); // 900 m + new base + capture
        Assert.Equal(2, (await rival.GetAsync("/api/territories/mine")).GetArrayLength());
        Assert.Single((await rival.GetAsync("/api/notifications")).EnumerateArray());
    }

    [DatabaseFact]
    public async Task A_phone_that_updates_every_40_seconds_still_counts()
    {
        var a = await _api.JoinAsync();
        var points = new Place().Walk(Ago(2), (0, 0), (840, 0)).Where((_, i) => i % 8 == 0);
        var result = await a.CompleteAsync(await a.UploadAsync(points));
        Assert.InRange(result.GetProperty("distanceMeters").GetDouble(), 830, 850);
        Assert.Equal(JsonValueKind.Null, result.GetProperty("routeBreaks").ValueKind);
    }

    [DatabaseFact]
    public async Task A_loop_with_a_short_dropout_is_still_filled()
    {
        var a = await _api.JoinAsync();
        var place = new Place();
        var points = place.Walk(Ago(2), (0, 0), (300, 0), (300, 300), (60, 300))
            .Concat(place.Walk(Ago(2).AddSeconds(700), (0, 300), (0, 0)));
        var result = await a.CompleteAsync(await a.UploadAsync(points));
        Assert.Equal(1, result.GetProperty("routeBreaks").GetArrayLength());
        Assert.True(result.GetProperty("territory").GetProperty("areaSqM").GetDouble() > 90_000);
    }

    [DatabaseFact]
    public async Task Paused_time_is_left_out_of_the_duration()
    {
        var a = await _api.JoinAsync();
        var place = new Place();
        async Task<int> Seconds(double hoursAgo, int paused) =>
            (await a.CompleteAsync(await a.UploadAsync(place.Walk(Ago(hoursAgo), (0, 0), (420, 0))), paused: paused))
                .GetProperty("durationSeconds").GetInt32();
        Assert.InRange(await Seconds(6, 0), 299, 301);
        Assert.InRange(await Seconds(4, 100), 199, 201);
        Assert.InRange(await Seconds(2, -50), 299, 301);
    }

    [DatabaseFact]
    public async Task Unusable_original_readings_never_block_a_save()
    {
        var a = await _api.JoinAsync();
        var place = new Place();
        object[] tracks = [new[] { new double?[] { 1e12, 17, 78, 5, null } }, new[] { new double?[] { 1, 2 } },
            new[] { new double?[] { 1e12, 99, 78, 5, 1 } }, Array.Empty<double?[]>()];
        for (int i = 0; i < tracks.Length; i++)
        {
            var id = await a.UploadAsync(place.Walk(Ago(2 + i), (0, 0), (400, 0)), tracks[i]);
            Assert.Equal("Completed", (await a.CompleteAsync(id)).GetProperty("status").GetString());
            Assert.Equal(i == 0, await _api.HasRawTrackAsync(id));
        }
    }

    [DatabaseFact]
    public async Task Bad_input_is_a_clear_400()
    {
        var a = await _api.JoinAsync();
        async Task Rejects(Task<HttpResponseMessage> call)
        {
            var response = await call;
            Assert.True(response.StatusCode == HttpStatusCode.BadRequest, $"{response.StatusCode}: {await response.Content.ReadAsStringAsync()}");
        }
        object SignUp(string name, string email, string password) => new { username = name, email, password };

        await Rejects(a.Http.PostAsJsonAsync("/api/auth/register", SignUp("ok", "not-an-email", "correct-horse")));
        await Rejects(a.Http.PostAsJsonAsync("/api/auth/register", SignUp("ok", "a@example.com", "short")));
        await Rejects(a.Http.PostAsJsonAsync("/api/auth/register", SignUp(new string('x', 60), "a@example.com", "correct-horse")));
        await Rejects(a.Http.PostAsJsonAsync("/api/auth/register", SignUp(a.Name, $"{a.Name}@example.com", "correct-horse")));
        await Rejects(a.Http.GetAsync("/api/territories/nearby?lat=95&lng=0"));
        await Rejects(a.Http.GetAsync("/api/auth/me?utcOffsetMinutes=9999"));

        var id = await a.UploadAsync(new Place().Walk(Ago(1), (0, 0), (50, 0)));
        await Rejects(a.Http.PutAsJsonAsync($"/api/activities/{id}/points",
            new { points = new Place().Walk(DateTime.UtcNow.AddDays(3), (0, 0), (50, 0)) }));
    }
}

public class StrictApiFactory : ApiFactory
{
    protected override Dictionary<string, string> Settings => new()
    {
        ["RateLimits:AuthPerMinute"] = "4",
        ["Territory:CooldownHours"] = "1",
        ["Activity:MaxPointsPerActivity"] = "250"
    };
}

public class LimitTests : IClassFixture<StrictApiFactory>
{
    private readonly StrictApiFactory _api;
    public LimitTests(StrictApiFactory api) => _api = api;

    [DatabaseFact]
    public async Task Cooldown_point_cap_and_login_limit_are_enforced()
    {
        var (a, b, place) = (await _api.JoinAsync(), await _api.JoinAsync(), new Place());
        var start = DateTime.UtcNow.AddHours(-3);
        await a.WalkAsync(place, start, (0, 0), (300, 0), (300, 300), (0, 300), (0, 0));

        // Entirely inside a protected base: the walk counts, the ground does not change hands.
        var inside = await b.WalkAsync(place, start, (100, 100), (200, 100), (200, 200), (100, 200), (100, 100));
        Assert.Equal("Completed", inside.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, inside.GetProperty("territory").ValueKind);

        var id = await a.UploadAsync(place.Walk(start, (0, 0), (50, 0)));
        var tooMany = await a.Http.PutAsJsonAsync($"/api/activities/{id}/points",
            new { points = place.Walk(start, (0, 0), (2000, 0)) });
        Assert.Equal(HttpStatusCode.BadRequest, tooMany.StatusCode);

        var codes = new List<HttpStatusCode>();
        for (int i = 0; i < 3; i++) // two sign-ups above already used half the budget
            codes.Add((await a.Http.PostAsJsonAsync("/api/auth/login",
                new { email = $"{a.Name}@example.com", password = "wrong" })).StatusCode);
        Assert.Equal(new[] { HttpStatusCode.BadRequest, HttpStatusCode.BadRequest, HttpStatusCode.TooManyRequests }, codes);
    }
}
