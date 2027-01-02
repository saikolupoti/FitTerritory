using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FitTerritory.Application.Common;
using FitTerritory.Application.Interfaces;
using FitTerritory.Application.Services;
using FitTerritory.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace FitTerritory.Tests;

// Fair play and error alerts that need no server.
public class SafetyRuleTests
{
    private static readonly DateTime Start = new(2026, 1, 1, 6, 0, 0, DateTimeKind.Utc);

    // A route in metres as phone readings: [time, latitude, longitude, accuracy, speed].
    private static List<double?[]> Readings(Func<int, (double X, double Y)> at, Func<int, double> accuracy, int count = 600) =>
        Enumerable.Range(0, count).Select(i =>
        {
            var (x, y) = at(i);
            return new double?[] { 1_767_250_000_000 + i * 1000, Math.Round(17.44 + y / 111_195, 7),
                Math.Round(78.38 + x / (111_195 * Math.Cos(17.44 * Math.PI / 180)), 7), accuracy(i), 1.4 };
        }).ToList();

    private static (double X, double Y) Square(double d)
    {
        const double side = 150;
        d %= 4 * side;
        return d < side ? (d, 0) : d < 2 * side ? (side, d - side) : d < 3 * side ? (3 * side - d, side) : (0, 4 * side - d);
    }

    [Fact]
    public void A_computed_route_is_recognised()
    {
        Assert.True(FairPlay.LooksGenerated(Readings(i => Square(i * 1.4), _ => 5)));
        Assert.True(FairPlay.LooksGenerated(Readings(i => (i * 1.4, i * 0.7), _ => 1)));
    }

    // The worst honest case: a phone that always reports one accuracy and smooths strongly.
    [Theory]
    [InlineData(0.05)]
    [InlineData(0.1)]
    [InlineData(0.3)]
    public void Real_phones_pass(double wander)
    {
        for (int seed = 0; seed < 40; seed++)
        {
            var random = new Random(seed);
            double ex = 0, ey = 0, d = 0;
            double Noise() => Math.Sqrt(-2 * Math.Log(1 - random.NextDouble())) * Math.Cos(2 * Math.PI * random.NextDouble());
            var walk = Enumerable.Range(0, 600).Select(_ =>
            {
                d += 1.4 + 0.08 * Noise();
                ex = 0.98 * ex + wander * Noise(); ey = 0.98 * ey + wander * Noise();
                var (x, y) = Square(d);
                return (x + ex, y + ey);
            }).ToList();
            Assert.False(FairPlay.LooksGenerated(Readings(i => walk[i], _ => 5)), $"seed {seed}");
        }
    }

    [Fact]
    public void Too_little_or_varied_data_is_never_accused()
    {
        Assert.False(FairPlay.LooksGenerated([]));
        Assert.False(FairPlay.LooksGenerated(Readings(i => (i * 1.4, 0), _ => 5, 50)));
        Assert.False(FairPlay.LooksGenerated(Readings(i => (i * 1.4, 0), i => 5 + i % 3)));
        Assert.False(FairPlay.LooksGenerated(Readings(_ => (0, 0), _ => 5)));
    }

    private static ErrorReporter Reporter(string owner = "owner@example.com") =>
        new(Options.Create(new EmailSettings { ApiKey = "k", From = "a@example.com", OwnerAddress = owner }));

    [Fact]
    public void Repeated_errors_become_one_email_an_hour()
    {
        var errors = Reporter();
        Guid one = Guid.NewGuid(), two = Guid.NewGuid();
        for (int i = 0; i < 3; i++) errors.Report("saving a walk", "TimeoutException: too slow", null, i == 0 ? one : two, false, Start);
        Assert.Empty(errors.Take(Start.AddSeconds(30)));
        var mail = Assert.Single(errors.Take(Start.AddMinutes(2)));
        Assert.Equal("owner@example.com", mail.To);
        Assert.Contains("3 times in 2 minutes, 2 players", mail.Text);

        errors.Report("saving a walk", "TimeoutException: too slow", null, one, false, Start.AddMinutes(10));
        Assert.Empty(errors.Take(Start.AddMinutes(30)));
        Assert.Contains("1 time in", Assert.Single(errors.Take(Start.AddMinutes(63))).Text);
    }

    [Fact]
    public void The_app_cannot_use_up_the_emails_of_a_day()
    {
        var errors = Reporter();
        for (int i = 0; i < 30; i++) errors.Report("/map", $"broken {i}", null, null, true, Start);
        Assert.Equal(6, errors.Take(Start.AddMinutes(2)).Count);
        for (int i = 0; i < 30; i++) errors.Report("saving", $"broken {i}", null, null, false, Start);
        Assert.Equal(4, errors.Take(Start.AddMinutes(2)).Count);
    }

    [Fact]
    public void Nothing_is_gathered_without_an_owner()
    {
        var errors = Reporter("");
        errors.Report("x", "y", null, null, false, Start);
        Assert.Empty(errors.Take(Start.AddMinutes(5)));
    }

    [Fact]
    public void Errors_carry_no_personal_details()
    {
        var clean = ErrorReporter.Clean("Bad row for asha@example.com at 17.44123, -78.38123 in 11111111-1111-1111-1111-111111111111 /x?lat=17.4&n=Asha\nsecond line", 300);
        Assert.Equal("Bad row for [email] at [number], [number] in [id] /x?...", clean);
        Assert.Equal(13, ErrorReporter.Clean(new string('a', 5000), 10).Length);
    }

    [Fact]
    public void Emails_cannot_carry_markup() =>
        Assert.DoesNotContain("<script>", Mails.Error("o@example.com", "<script>", [("<script>", "<script>")]).Html);
}

public class AccountTests : IClassFixture<AccountTests.Factory>
{
    public class Factory : ApiFactory
    {
        protected override Dictionary<string, string> Settings => new()
        {
            ["Email:ApiKey"] = "test-key", ["Email:From"] = "hello@example.com", ["Email:OwnerAddress"] = "owner@example.com"
        };
    }

    private readonly Factory _app;
    public AccountTests(Factory app) => _app = app;

    private static string Email(Player p) => $"{p.Name}@example.com";
    private static async Task<string> ErrorOf(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString()!;
    }

    private async Task<string> CodeForAsync(HttpClient http, string email)
    {
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/auth/forgot", new { email })).StatusCode);
        for (int i = 0; i < 100; i++)
        {
            var mail = _app.Mails.Received.LastOrDefault(m => m.GetProperty("to")[0].GetProperty("email").GetString() == email);
            if (mail.ValueKind == JsonValueKind.Object) return mail.GetProperty("subject").GetString()![..6];
            await Task.Delay(50);
        }
        throw new TimeoutException("No email arrived.");
    }

    private async Task ChangeAsync(Func<IAppDbContext, Task> change)
    {
        using var scope = _app.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<IAppDbContext>();
        await change(db);
        await db.SaveChangesAsync();
    }

    private static string Wrong(string code) => code == "123456" ? "654321" : "123456";

    [DatabaseFact]
    public async Task A_code_changes_the_password_once_and_ends_other_sessions()
    {
        var player = await _app.JoinAsync();
        var http = _app.CreateClient();
        await player.GetAsync("/api/auth/me");
        var code = await CodeForAsync(http, Email(player));

        Assert.Contains("4 tries", await ErrorOf(await http.PostAsJsonAsync("/api/auth/forgot/check", new { email = Email(player), code = Wrong(code) })));
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/auth/forgot/check",
            new { email = " " + Email(player).ToUpperInvariant(), code = code[..3] + " " + code[3..] })).StatusCode);
        Assert.Contains("8 characters", await ErrorOf(await http.PostAsJsonAsync("/api/auth/forgot/reset", new { email = Email(player), code, password = "short" })));

        var saved = await http.PostAsJsonAsync("/api/auth/forgot/reset", new { email = Email(player), code, password = "new-password-1" });
        saved.EnsureSuccessStatusCode();
        var token = (await saved.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();

        Assert.Equal(HttpStatusCode.Unauthorized, (await player.Http.GetAsync("/api/auth/me")).StatusCode);
        http.DefaultRequestHeaders.Authorization = new("Bearer", token);
        (await http.GetAsync("/api/auth/me")).EnsureSuccessStatusCode();

        await ErrorOf(await http.PostAsJsonAsync("/api/auth/login", new { email = Email(player), password = "correct-horse" }));
        (await http.PostAsJsonAsync("/api/auth/login", new { email = Email(player), password = "new-password-1" })).EnsureSuccessStatusCode();
        Assert.Contains("expired", await ErrorOf(await http.PostAsJsonAsync("/api/auth/forgot/reset", new { email = Email(player), code, password = "new-password-2" })));
    }

    [DatabaseFact]
    public async Task Guessing_stops_after_five_tries_even_in_parallel()
    {
        var player = await _app.JoinAsync();
        var http = _app.CreateClient();
        var code = await CodeForAsync(http, Email(player));
        var answers = await Task.WhenAll(Enumerable.Range(0, 8).Select(async _ =>
            await ErrorOf(await http.PostAsJsonAsync("/api/auth/forgot/check", new { email = Email(player), code = Wrong(code) }))));
        Assert.Equal(4, answers.Count(a => a.Contains("left")));
        Assert.Contains("Too many", await ErrorOf(await http.PostAsJsonAsync("/api/auth/forgot/check", new { email = Email(player), code })));
    }

    [DatabaseFact]
    public async Task Old_codes_stop_working_and_emails_are_limited()
    {
        var player = await _app.JoinAsync();
        var http = _app.CreateClient();
        var code = await CodeForAsync(http, Email(player));
        int mine() => _app.Mails.Received.Count(m => m.GetProperty("to")[0].GetProperty("email").GetString() == Email(player));

        await http.PostAsJsonAsync("/api/auth/forgot", new { email = Email(player) }); // straight away: no second email
        await Task.Delay(200);
        Assert.Equal(1, mine());

        await ChangeAsync(async db => (await db.PasswordResets.SingleAsync(r => r.UserId == player.Id)).ExpiresAt = DateTime.UtcNow.AddSeconds(-1));
        Assert.Contains("expired", await ErrorOf(await http.PostAsJsonAsync("/api/auth/forgot/check", new { email = Email(player), code })));

        await ChangeAsync(async db =>
        {
            var reset = await db.PasswordResets.SingleAsync(r => r.UserId == player.Id);
            (reset.SentAt, reset.SentToday) = (DateTime.UtcNow.AddSeconds(-58), 5);
        });
        // Just after midnight UTC the count starts again, so only check when both are on one day.
        if (DateTime.UtcNow.TimeOfDay > TimeSpan.FromMinutes(2))
            Assert.Contains("tomorrow", await ErrorOf(await http.PostAsJsonAsync("/api/auth/forgot", new { email = Email(player) })));
    }

    [DatabaseFact]
    public async Task An_unknown_email_gets_the_same_answer_and_no_mail()
    {
        var http = _app.CreateClient();
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/auth/forgot", new { email = "nobody-here@example.com" })).StatusCode);
        await Task.Delay(200);
        Assert.DoesNotContain(_app.Mails.Received, m => m.GetProperty("to")[0].GetProperty("email").GetString() == "nobody-here@example.com");
    }

    [DatabaseFact]
    public async Task Deleting_removes_everything_and_frees_the_land()
    {
        var place = new Place();
        Player leaver = await _app.JoinAsync(), rival = await _app.JoinAsync();
        var start = DateTime.UtcNow.AddHours(-5);
        (double, double)[] loop = [(0, 0), (200, 0), (200, 200), (0, 200), (0, 0)];
        await rival.WalkAsync(place, start, loop);
        await leaver.WalkAsync(place, start.AddHours(1), loop);
        await leaver.Http.PutAsync($"/api/friends/{rival.Id}", null);
        await rival.Http.PutAsync($"/api/friends/{leaver.Id}", null);
        Assert.Contains(leaver.Name, (await rival.GetAsync("/api/notifications")).ToString());

        var contents = await leaver.GetAsync("/api/auth/contents");
        Assert.Equal((1, 1, 1), (contents.GetProperty("activities").GetInt32(), contents.GetProperty("bases").GetInt32(), contents.GetProperty("friends").GetInt32()));
        Assert.True(contents.GetProperty("points").GetInt32() > 0);

        Assert.Contains("isn't right", await ErrorOf(await leaver.Http.PostAsJsonAsync("/api/auth/delete", new { password = "wrong" })));
        (await leaver.GetAsync("/api/auth/me")).GetProperty("username");
        Assert.Equal(HttpStatusCode.NoContent, (await leaver.Http.PostAsJsonAsync("/api/auth/delete", new { password = "correct-horse" })).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await leaver.Http.GetAsync("/api/auth/me")).StatusCode);
        var (lat, lng) = place.At(100, 100);
        Assert.Equal(0, (await rival.GetAsync(FormattableString.Invariant($"/api/territories/nearby?lat={lat}&lng={lng}&radius=2000"))).GetArrayLength());
        Assert.DoesNotContain(leaver.Name, (await rival.GetAsync("/api/notifications")).ToString());
        Assert.DoesNotContain(leaver.Name, (await rival.GetAsync("/api/friends")).ToString());
        await ChangeAsync(async db =>
        {
            Assert.False(await db.Activities.AnyAsync(a => a.UserId == leaver.Id));
            Assert.False(await db.ActivityPoints.AnyAsync(p => p.Activity!.UserId == leaver.Id));
            Assert.False(await db.RivalScores.AnyAsync(r => r.WinnerId == leaver.Id || r.LoserId == leaver.Id));
        });

        // The land can be won again, and the email used again.
        Assert.Equal("Created", (await rival.WalkAsync(place, start.AddHours(2), loop)).GetProperty("territory").GetProperty("action").GetString());
        (await _app.CreateClient().PostAsJsonAsync("/api/auth/register",
            new { username = "again", email = Email(leaver), password = "correct-horse" })).EnsureSuccessStatusCode();
    }

    [DatabaseFact]
    public async Task Taking_the_same_rivals_land_pays_once_a_day()
    {
        var place = new Place();
        Player a = await _app.JoinAsync(), b = await _app.JoinAsync(), c = await _app.JoinAsync();
        var start = DateTime.UtcNow.AddHours(-9);
        (double, double)[] loop = [(0, 0), (200, 0), (200, 200), (0, 200), (0, 0)];
        async Task<JsonElement> Take(Player p, int hour) => (await p.WalkAsync(place, start.AddHours(hour), loop)).GetProperty("territory");

        await Take(a, 0);
        var first = await Take(b, 1);
        Assert.Equal((150, false), (first.GetProperty("bonusPoints").GetInt32(), first.GetProperty("repeatRival").GetBoolean()));
        Assert.Equal(150, (await Take(a, 2)).GetProperty("bonusPoints").GetInt32()); // winning it back pays once too

        var again = await Take(b, 3);
        Assert.Equal(("Captured", 0, true), (again.GetProperty("action").GetString(), again.GetProperty("bonusPoints").GetInt32(), again.GetProperty("repeatRival").GetBoolean()));
        Assert.Equal(150, (await Take(c, 4)).GetProperty("bonusPoints").GetInt32()); // someone else

        await ChangeAsync(async db =>
        {
            foreach (var r in await db.RivalScores.Where(r => r.WinnerId == b.Id).ToListAsync()) r.LastBonusAt = DateTime.UtcNow.AddDays(-1);
        });
        await Take(a, 5);
        Assert.Equal(150, (await Take(b, 6)).GetProperty("bonusPoints").GetInt32()); // the next day
    }

    [DatabaseFact]
    public async Task A_ride_is_listed_but_earns_nothing()
    {
        var place = new Place();
        var player = await _app.JoinAsync();
        (double, double)[] loop = [(0, 0), (400, 0), (400, 400), (0, 400), (0, 0)];
        var start = DateTime.UtcNow.AddHours(-6);

        var ride = await player.CompleteAsync(await player.UploadAsync(place.Move(22 / 3.6, start, loop)));
        Assert.Equal(("Rejected", "fast", 0), (ride.GetProperty("status").GetString(), ride.GetProperty("rejectCode").GetString(), ride.GetProperty("pointsEarned").GetInt32()));
        Assert.Contains("22 km/h", ride.GetProperty("rejectReason").GetString());
        Assert.Equal("fast", (await player.GetAsync("/api/activities/mine"))[0].GetProperty("rejectCode").GetString());
        Assert.Equal(0, (await player.GetAsync("/api/auth/me")).GetProperty("totalPoints").GetInt32());
        Assert.Equal(0, (await player.GetAsync("/api/territories/mine")).GetArrayLength());
    }

    // type 0 is what the app sends now, and what an older app sends after choosing Walk.
    [DatabaseTheory]
    [InlineData(0)]
    [InlineData(1)]
    public async Task Walking_and_running_mix_freely_in_one_activity(int type)
    {
        var place = new Place();
        var player = await _app.JoinAsync();
        var start = DateTime.UtcNow.AddHours(-6);
        (double X, double Y)[] corners = [(0, 0), (400, 0), (400, 400), (0, 400), (0, 0)];
        double[] kmh = [5, 16, 5, 18];
        var points = new List<object>();
        for (int i = 0; i < kmh.Length; i++)
        {
            points.AddRange(place.Move(kmh[i] / 3.6, start, corners[i], corners[i + 1]).Skip(i == 0 ? 0 : 1));
            start = start.AddSeconds(400 / (kmh[i] / 3.6));
        }
        var result = await player.CompleteAsync(await player.UploadAsync(points, type: type));
        Assert.Equal("Completed", result.GetProperty("status").GetString());
        Assert.Equal("Created", result.GetProperty("territory").GetProperty("action").GetString());
        Assert.InRange(result.GetProperty("distanceMeters").GetDouble(), 1560, 1640);
    }

    [DatabaseFact]
    public async Task Riding_home_after_a_walk_keeps_the_walk()
    {
        var place = new Place();
        var player = await _app.JoinAsync();
        var start = DateTime.UtcNow.AddHours(-6);
        (double, double)[] loop = [(0, 0), (250, 0), (250, 250), (0, 250), (0, 0)];
        var points = place.Move(1.4, start, loop).ToList();
        points.AddRange(place.Move(21 / 3.6, start.AddSeconds(1000 / 1.4), (0, 0), (-1500, 0)).Skip(1)); // just above the limit
        var result = await player.CompleteAsync(await player.UploadAsync(points));
        Assert.Equal("Completed", result.GetProperty("status").GetString());
        Assert.Equal("Created", result.GetProperty("territory").GetProperty("action").GetString());
        Assert.InRange(result.GetProperty("distanceMeters").GetDouble(), 970, 1030);
        Assert.Contains("looked like a ride", result.GetProperty("note").GetString());
    }

    [DatabaseFact]
    public async Task A_car_trip_is_refused_as_a_ride()
    {
        var player = await _app.JoinAsync();
        var result = await player.CompleteAsync(await player.UploadAsync(new Place().Move(11, DateTime.UtcNow.AddHours(-2), (0, 0), (4000, 0))));
        Assert.Equal(("fast", 0), (result.GetProperty("rejectCode").GetString(), result.GetProperty("pointsEarned").GetInt32()));
    }

    [DatabaseFact]
    public async Task The_app_can_report_errors_but_not_flood()
    {
        var http = _app.CreateClient();
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/errors", new { page = "/map", message = "x is undefined", line = "at f" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await http.PostAsJsonAsync("/api/errors", new { })).StatusCode);
        var codes = new List<HttpStatusCode>();
        for (int i = 0; i < 12; i++) codes.Add((await http.PostAsJsonAsync("/api/errors", new { message = "m" })).StatusCode);
        Assert.Contains(HttpStatusCode.TooManyRequests, codes);
    }
}

public class WithoutEmailTests : IClassFixture<WithoutEmailTests.Factory>
{
    public class Factory : ApiFactory
    {
        protected override Dictionary<string, string> Settings => new() { ["Activity:CheckFakeGps"] = "true" };
    }

    private readonly Factory _app;
    public WithoutEmailTests(Factory app) => _app = app;

    [DatabaseFact]
    public async Task Forgot_password_stays_off_until_email_is_set_up()
    {
        var http = _app.CreateClient();
        Assert.False((await http.GetFromJsonAsync<JsonElement>("/api/auth/options")).GetProperty("passwordReset").GetBoolean());
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/api/auth/forgot", new { email = "a@example.com" })).StatusCode);
    }

    [DatabaseFact]
    public async Task A_computed_walk_wins_nothing()
    {
        var player = await _app.JoinAsync();
        var result = await player.WalkAsync(new Place(), DateTime.UtcNow.AddHours(-2), (0, 0), (200, 0), (200, 200), (0, 200), (0, 0));
        Assert.Equal(("gps", 0), (result.GetProperty("rejectCode").GetString(), result.GetProperty("pointsEarned").GetInt32()));
    }
}
