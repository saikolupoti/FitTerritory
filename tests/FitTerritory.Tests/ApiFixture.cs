using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FitTerritory.Application.Interfaces;
using FitTerritory.Application.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

// Test servers migrate the same database at startup, so run them one at a time.
[assembly: CollectionBehavior(DisableTestParallelization = true)]

namespace FitTerritory.Tests;

// API tests need a disposable PostGIS database; without one they are skipped.
public sealed class DatabaseFactAttribute : FactAttribute
{
    public static readonly string? Connection = Environment.GetEnvironmentVariable("FITTERRITORY_TEST_DB");

    public DatabaseFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Connection))
            Skip = "Set FITTERRITORY_TEST_DB to a disposable PostGIS connection string.";
    }
}

public sealed class DatabaseTheoryAttribute : TheoryAttribute
{
    public DatabaseTheoryAttribute() => Skip = new DatabaseFactAttribute().Skip;
}

public class ApiFactory : WebApplicationFactory<Program>
{
    protected virtual Dictionary<string, string> Settings => new();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Default", DatabaseFactAttribute.Connection);
        builder.UseSetting("RateLimits:AuthPerMinute", "10000");
        builder.UseSetting("Territory:SharedWindowSeconds", "-1"); // capture immediately
        builder.UseSetting("Territory:HiddenRadiusMeters", "0"); // simple shapes; see PrivacyTests
        builder.UseSetting("Activity:CheckFakeGps", "false"); // test walks are perfectly regular
        foreach (var (key, value) in Settings) builder.UseSetting(key, value);
        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IReverseGeocoder>();
            services.AddSingleton<IReverseGeocoder>(new FakeGeocoder());
            services.AddHttpClient<WebPushClient>().ConfigurePrimaryHttpMessageHandler(() => Pushes);
            services.AddHttpClient<MailClient>().ConfigurePrimaryHttpMessageHandler(() => Mails);
        });
    }

    public FakePushService Pushes { get; } = new();
    public FakeMailService Mails { get; } = new();

    private sealed class FakeGeocoder : IReverseGeocoder
    {
        public Task<string?> CityAsync(double lat, double lng, CancellationToken ct = default) =>
            Task.FromResult<string?>("Testville");
    }

    public async Task<bool> HasRawTrackAsync(Guid activityId)
    {
        using var scope = Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<IAppDbContext>()
            .ActivityRawTracks.FindAsync(activityId) != null;
    }

    public async Task<Player> JoinAsync(string? city = null)
    {
        var client = CreateClient();
        var name = "p" + Guid.NewGuid().ToString("N")[..12];
        var response = await client.PostAsJsonAsync("/api/auth/register",
            new { username = name, email = $"{name}@example.com", password = "correct-horse", city });
        response.EnsureSuccessStatusCode();
        var auth = await response.Content.ReadFromJsonAsync<JsonElement>();
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", auth.GetProperty("token").GetString());
        return new Player(client, name, auth.GetProperty("userId").GetGuid());
    }
}

// Stands in for the email service: nothing leaves the computer.
public sealed class FakeMailService : HttpMessageHandler
{
    public System.Collections.Concurrent.ConcurrentQueue<JsonElement> Received { get; } = new();

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        Assert.Equal("test-key", request.Headers.GetValues("api-key").Single());
        Received.Enqueue(await request.Content!.ReadFromJsonAsync<JsonElement>(ct));
        return new HttpResponseMessage(System.Net.HttpStatusCode.Created);
    }

    protected override void Dispose(bool disposing) { }
}

// Stands in for the browsers' push services: nothing leaves the computer.
public sealed class FakePushService : HttpMessageHandler
{
    public System.Collections.Concurrent.ConcurrentQueue<(string Url, string Authorization, byte[] Body)> Received { get; } = new();

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var url = request.RequestUri!.ToString();
        Received.Enqueue((url, request.Headers.GetValues("Authorization").Single(), await request.Content!.ReadAsByteArrayAsync(ct)));
        return new HttpResponseMessage(url.Contains("gone") ? System.Net.HttpStatusCode.Gone : System.Net.HttpStatusCode.Created);
    }

    protected override void Dispose(bool disposing) { } // shared by every client the factory makes
}

public sealed record Player(HttpClient Http, string Name, Guid Id)
{
    public async Task<JsonElement> GetAsync(string path) =>
        await Http.GetFromJsonAsync<JsonElement>(path);

    public async Task<Guid> UploadAsync(IEnumerable<object> points, object? rawTrack = null, int type = 0)
    {
        var start = await Http.PostAsJsonAsync("/api/activities/start",
            new { activityType = type, clientActivityId = Guid.NewGuid() });
        start.EnsureSuccessStatusCode();
        var id = (await start.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("activityId").GetGuid();
        var upload = await Http.PutAsJsonAsync($"/api/activities/{id}/points", new { points, rawTrack });
        Assert.True(upload.IsSuccessStatusCode, await upload.Content.ReadAsStringAsync());
        return id;
    }

    public async Task<JsonElement> CompleteAsync(Guid id, int offset = 0, int paused = 0)
    {
        var done = await Http.PostAsync($"/api/activities/{id}/complete?utcOffsetMinutes={offset}&pausedSeconds={paused}", null);
        Assert.True(done.IsSuccessStatusCode, await done.Content.ReadAsStringAsync());
        return await done.Content.ReadFromJsonAsync<JsonElement>();
    }

    public async Task<JsonElement> WalkAsync(Place place, DateTime start, params (double X, double Y)[] corners) =>
        await CompleteAsync(await UploadAsync(place.Walk(start, corners)));
}

// A random spot far from other tests; corners are metres east/north of it.
public sealed class Place
{
    private readonly double _lat = Random.Shared.NextDouble() * 80 - 40;
    private readonly double _lng = Random.Shared.NextDouble() * 340 - 170;

    public IEnumerable<object> Walk(DateTime start, params (double X, double Y)[] corners) => Move(1.4, start, corners);

    public IEnumerable<object> Move(double speed, DateTime start, params (double X, double Y)[] corners)
    {
        const double step = 7;
        double t = 0;
        var points = new List<object> { Point(corners[0], start) };
        for (int i = 1; i < corners.Length; i++)
        {
            var (a, b) = (corners[i - 1], corners[i]);
            double length = Math.Sqrt(Math.Pow(b.X - a.X, 2) + Math.Pow(b.Y - a.Y, 2));
            int steps = (int)Math.Ceiling(length / step);
            for (int s = 1; s <= steps; s++)
            {
                t += length / steps / speed;
                double f = (double)s / steps;
                points.Add(Point((a.X + (b.X - a.X) * f, a.Y + (b.Y - a.Y) * f), start.AddSeconds(t)));
            }
        }
        return points;
    }

    public (double Lat, double Lng) At(double x, double y) =>
        (_lat + y / 111_195, _lng + x / (111_195 * Math.Cos(_lat * Math.PI / 180)));

    private object Point((double X, double Y) at, DateTime time) => new
    {
        lat = _lat + at.Y / 111_195,
        lng = _lng + at.X / (111_195 * Math.Cos(_lat * Math.PI / 180)),
        accuracy = 5.0,
        speed = 1.4,
        recordedAt = time,
        isMock = false
    };
}
