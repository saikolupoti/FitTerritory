using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FitTerritory.Application.Common;
using FitTerritory.Application.Interfaces;
using FitTerritory.Application.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;

namespace FitTerritory.Tests;

public class SocialRuleTests
{
    [Theory]
    [InlineData("  Lake   Kingdom ", "Lake Kingdom")]
    [InlineData("Line\nbreak\tname", "Line break name")]
    [InlineData("హైదరాబాద్ కోట", "హైదరాబాద్ కోట")]
    [InlineData("ab\u202Ecd\u200Bef", "abcdef")] // cannot turn text around or hide in it
    [InlineData("Fort 🏰", "Fort 🏰")]
    public void Names_are_cleaned(string given, string kept) => Assert.Equal(kept, BaseNames.Clean(given));

    [Theory]
    [InlineData(null)]
    [InlineData(" a ")]
    [InlineData("!!!")]
    [InlineData("\u200B\u200B\u200B")]
    [InlineData("This name is far too long for a map")]
    public void Names_that_say_nothing_or_too_much_are_refused(string? given) =>
        Assert.Throws<AppException>(() => BaseNames.Clean(given));

    [Theory]
    [InlineData("https://fcm.googleapis.com/fcm/send/abc", true)]
    [InlineData("https://web.push.apple.com/abc", true)]
    [InlineData("https://updates.push.services.mozilla.com/wpush/v2/abc", true)]
    [InlineData("http://fcm.googleapis.com/x", false)]
    [InlineData("https://fcm.googleapis.com:8443/x", false)]
    [InlineData("https://fcm.googleapis.com@10.0.0.1/x", false)]
    [InlineData("https://evilpush.apple.com.example.com/x", false)]
    [InlineData("https://evilfcm.googleapis.com/x", false)]
    [InlineData("https://localhost/x", false)]
    [InlineData("https://169.254.169.254/latest", false)]
    [InlineData("not an address", false)]
    public void The_server_only_calls_known_push_services(string endpoint, bool ok) =>
        Assert.Equal(ok, WebPushClient.IsKnown(endpoint));

    // The worked example in RFC 8291, appendix A.
    [Fact]
    public void Messages_are_encrypted_as_the_standard_says()
    {
        static byte[] B(string s) => Base64UrlEncoder.DecodeBytes(s);
        var point = B("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8");
        using var own = ECDiffieHellman.Create(new ECParameters
        {
            Curve = ECCurve.NamedCurves.nistP256,
            Q = new ECPoint { X = point[1..33], Y = point[33..] },
            D = B("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")
        });
        var sealedText = WebPushCrypto.Encrypt("When I grow up, I want to be a watermelon"u8.ToArray(),
            "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
            "BTBZMqHH6r4Tts7J_aSIgg", own, B("DGv6ra1nlYgDCS1FRnbzlw"));
        Assert.Equal("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
            Base64UrlEncoder.Encode(sealedText));
    }

    [Fact]
    public void The_sender_is_signed_for_the_right_service()
    {
        var (publicKey, privateKey) = WebPushCrypto.NewKeys();
        var header = WebPushCrypto.Authorization(new("https://fcm.googleapis.com/fcm/send/abc"), "https://example.com", publicKey, privateKey, DateTime.UtcNow);
        var token = header["vapid t=".Length..header.IndexOf(", k=", StringComparison.Ordinal)].Split('.');
        var point = Base64UrlEncoder.DecodeBytes(publicKey);
        using var key = ECDsa.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new() { X = point[1..33], Y = point[33..] } });
        Assert.True(key.VerifyData(Encoding.ASCII.GetBytes($"{token[0]}.{token[1]}"), Base64UrlEncoder.DecodeBytes(token[2]), HashAlgorithmName.SHA256));
        Assert.Contains("\"aud\":\"https://fcm.googleapis.com\"", Base64UrlEncoder.Decode(token[1]));
    }
}

public class SocialApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _api;
    public SocialApiTests(ApiFactory api) => _api = api;

    private static readonly (double, double)[] Square = [(0, 0), (300, 0), (300, 300), (0, 300), (0, 0)];
    private static DateTime HoursAgo(double h) => DateTime.UtcNow.AddHours(-h);

    private static async Task<JsonElement> PutAsync(Player p, string path, object? body = null, HttpStatusCode expect = HttpStatusCode.OK)
    {
        var response = await p.Http.PutAsJsonAsync(path, body ?? new { });
        var text = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expect, $"{response.StatusCode}: {text}");
        return text.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(text);
    }

    private static async Task<int> AlertsAsync(Player p, string type) =>
        (await p.GetAsync("/api/notifications")).EnumerateArray().Count(n => n.GetProperty("type").GetString() == type);

    private static async Task<string[]> NamesAsync(Player p, string list) =>
        (await p.GetAsync("/api/friends")).GetProperty(list).EnumerateArray().Select(f => f.GetProperty("username").GetString()!).ToArray();

    private static async Task<string> CodeAsync(Player p, bool renew = false)
    {
        var response = await p.Http.PostAsync($"/api/friends/invite?renew={renew}", null);
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("code").GetString()!;
    }

    [DatabaseFact]
    public async Task A_request_is_accepted_by_adding_back()
    {
        var (a, b) = (await _api.JoinAsync(), await _api.JoinAsync());
        Assert.Equal("sent", (await PutAsync(a, $"/api/friends/{b.Id}")).GetProperty("state").GetString());
        Assert.Equal("sent", (await PutAsync(a, $"/api/friends/{b.Id}")).GetProperty("state").GetString());
        Assert.Equal(1, await AlertsAsync(b, "FriendRequest"));
        Assert.Equal([a.Name], await NamesAsync(b, "incoming"));
        Assert.Equal([b.Name], await NamesAsync(a, "sent"));
        Assert.Empty(await NamesAsync(a, "friends"));

        Assert.Equal("friends", (await PutAsync(b, $"/api/friends/{a.Id}")).GetProperty("state").GetString());
        Assert.Equal([b.Name], await NamesAsync(a, "friends"));
        Assert.Equal([a.Name], await NamesAsync(b, "friends"));
        Assert.Equal(1, await AlertsAsync(a, "FriendAccepted"));
        var ids = await a.GetAsync("/api/friends/ids");
        Assert.Equal(b.Id, ids.GetProperty("friends")[0].GetGuid());

        Assert.Equal(HttpStatusCode.NoContent, (await b.Http.DeleteAsync($"/api/friends/{a.Id}")).StatusCode);
        Assert.Empty(await NamesAsync(a, "friends"));
    }

    [DatabaseFact]
    public async Task A_declined_request_does_not_come_back()
    {
        var (a, b) = (await _api.JoinAsync(), await _api.JoinAsync());
        await PutAsync(a, $"/api/friends/{b.Id}");
        await b.Http.DeleteAsync($"/api/friends/{a.Id}");
        Assert.Empty(await NamesAsync(b, "incoming"));
        await a.Http.DeleteAsync($"/api/friends/{b.Id}"); // cannot clear it to ask again
        await PutAsync(a, $"/api/friends/{b.Id}");
        Assert.Empty(await NamesAsync(b, "incoming"));
        Assert.Equal(1, await AlertsAsync(b, "FriendRequest"));
        Assert.Equal("friends", (await PutAsync(b, $"/api/friends/{a.Id}")).GetProperty("state").GetString()); // a change of mind
    }

    [DatabaseFact]
    public async Task Two_people_adding_each_other_at_once_become_friends()
    {
        for (int i = 0; i < 5; i++)
        {
            var (a, b) = (await _api.JoinAsync(), await _api.JoinAsync());
            await Task.WhenAll(PutAsync(a, $"/api/friends/{b.Id}"), PutAsync(b, $"/api/friends/{a.Id}"));
            Assert.Equal([b.Name], await NamesAsync(a, "friends"));
        }
    }

    [DatabaseFact]
    public async Task Blocking_ends_the_friendship_and_stops_requests_and_links()
    {
        var (a, b) = (await _api.JoinAsync(), await _api.JoinAsync());
        var code = await CodeAsync(a);
        (await b.Http.PostAsJsonAsync("/api/friends/join", new { code })).EnsureSuccessStatusCode();
        await PutAsync(a, $"/api/friends/{b.Id}/block", expect: HttpStatusCode.NoContent);
        await PutAsync(a, $"/api/friends/{b.Id}/block", expect: HttpStatusCode.NoContent);
        Assert.Empty(await NamesAsync(b, "friends"));
        Assert.Empty(await NamesAsync(b, "blocked")); // they are not told
        await PutAsync(b, $"/api/friends/{a.Id}", expect: HttpStatusCode.BadRequest);
        Assert.Equal(HttpStatusCode.BadRequest, (await b.Http.PostAsJsonAsync("/api/friends/join", new { code })).StatusCode);
        Assert.Equal([b.Name], await NamesAsync(a, "blocked"));
        await a.Http.DeleteAsync($"/api/friends/{b.Id}/block");
        Assert.Equal("sent", (await PutAsync(b, $"/api/friends/{a.Id}")).GetProperty("state").GetString());
    }

    [DatabaseFact]
    public async Task An_invite_link_makes_friends_at_once_until_it_is_renewed()
    {
        var (a, b, c) = (await _api.JoinAsync(), await _api.JoinAsync(), await _api.JoinAsync());
        var codes = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => CodeAsync(a)));
        Assert.Single(codes.Distinct());

        var seen = await _api.CreateClient().GetStringAsync($"/api/friends/invite/{codes[0].ToUpperInvariant()}");
        Assert.Equal($"{{\"username\":\"{a.Name}\"}}", seen); // nothing else for people who are not signed in
        Assert.Equal(HttpStatusCode.NotFound, (await _api.CreateClient().GetAsync("/api/friends/invite/nothing")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _api.CreateClient().GetAsync("/api/friends")).StatusCode);

        Assert.Equal(HttpStatusCode.BadRequest, (await a.Http.PostAsJsonAsync("/api/friends/join", new { code = codes[0] })).StatusCode);
        for (int i = 0; i < 2; i++) (await b.Http.PostAsJsonAsync("/api/friends/join", new { code = codes[0] })).EnsureSuccessStatusCode();
        Assert.Equal([b.Name], await NamesAsync(a, "friends"));
        Assert.Equal(1, await AlertsAsync(a, "FriendJoined"));

        Assert.NotEqual(codes[0], await CodeAsync(a, renew: true));
        Assert.Equal(HttpStatusCode.BadRequest, (await c.Http.PostAsJsonAsync("/api/friends/join", new { code = codes[0] })).StatusCode);
    }

    [DatabaseFact]
    public async Task Taking_land_is_counted_and_shown_to_the_one_who_lost_it()
    {
        var (a, b) = (await _api.JoinAsync(), await _api.JoinAsync());
        await PutAsync(a, $"/api/friends/{b.Id}"); await PutAsync(b, $"/api/friends/{a.Id}");
        var place = new Place();
        await b.WalkAsync(place, HoursAgo(5), Square);
        var land = (await b.GetAsync("/api/territories/mine"))[0].GetProperty("id").GetGuid();
        await PutAsync(b, $"/api/territories/{land}/name", new { name = "Lake Kingdom" });
        await PutAsync(a, $"/api/territories/{land}/name", new { name = "Mine now" }, HttpStatusCode.BadRequest);
        Assert.Equal("Lake Kingdom", (await a.GetAsync($"/api/territories/{land}")).GetProperty("name").GetString());

        Assert.Equal("Captured", (await a.WalkAsync(place, HoursAgo(4), Square)).GetProperty("territory").GetProperty("action").GetString());
        var lost = Assert.Single((await b.GetAsync("/api/territories/lost")).EnumerateArray());
        Assert.Equal(("Lake Kingdom", a.Name), (lost.GetProperty("name").GetString(), lost.GetProperty("rivalUsername").GetString()));
        var alert = (await b.GetAsync("/api/notifications")).EnumerateArray().Single(n => n.GetProperty("type").GetString() == "BaseCaptured");
        Assert.Equal($"{a.Name} took your land", alert.GetProperty("title").GetString());
        Assert.Equal(lost.GetProperty("territoryId").GetGuid(), alert.GetProperty("territoryId").GetGuid());

        var (mine, theirs) = ((await a.GetAsync("/api/friends")).GetProperty("friends")[0], (await b.GetAsync("/api/friends")).GetProperty("friends")[0]);
        Assert.Equal((1, 0), (mine.GetProperty("takenFrom").GetInt32(), mine.GetProperty("lostTo").GetInt32()));
        Assert.Equal((0, 1), (theirs.GetProperty("takenFrom").GetInt32(), theirs.GetProperty("lostTo").GetInt32()));
        Assert.True(mine.GetProperty("weekPoints").GetInt32() > 0);

        // Won back: nothing to answer any more, and the count stays although the base it was on is gone.
        await b.WalkAsync(place, HoursAgo(3), Square);
        Assert.Equal(0, (await b.GetAsync("/api/territories/lost")).GetArrayLength());
        mine = (await a.GetAsync("/api/friends")).GetProperty("friends")[0];
        Assert.Equal((1, 1), (mine.GetProperty("takenFrom").GetInt32(), mine.GetProperty("lostTo").GetInt32()));
    }

    // ---- Notifications ----

    private sealed class Browser : IDisposable
    {
        public readonly ECDiffieHellman Key = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        public readonly byte[] Auth = RandomNumberGenerator.GetBytes(16);
        public readonly string Endpoint;
        public Browser(string kind = "send") => Endpoint = $"https://fcm.googleapis.com/fcm/{kind}/{Guid.NewGuid():N}";
        public byte[] Point { get { var p = Key.ExportParameters(false); return [4, .. p.Q.X!, .. p.Q.Y!]; } }
        public object Body(int offset = 0) => new { endpoint = Endpoint, p256dh = Base64UrlEncoder.Encode(Point), auth = Base64UrlEncoder.Encode(Auth), utcOffsetMinutes = offset };

        // What a real browser does with the message.
        public JsonElement Read(byte[] m)
        {
            var from = m[21..86];
            using var sender = ECDiffieHellman.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new() { X = from[1..33], Y = from[33..] } });
            var secret = HKDF.DeriveKey(HashAlgorithmName.SHA256, Key.DeriveRawSecretAgreement(sender.PublicKey), 32, Auth, [.. "WebPush: info\0"u8, .. Point, .. from]);
            var key = HKDF.DeriveKey(HashAlgorithmName.SHA256, secret, 16, m[..16], "Content-Encoding: aes128gcm\0"u8.ToArray());
            var nonce = HKDF.DeriveKey(HashAlgorithmName.SHA256, secret, 12, m[..16], "Content-Encoding: nonce\0"u8.ToArray());
            var text = new byte[m.Length - 86 - 16];
            using var aes = new AesGcm(key, 16);
            aes.Decrypt(nonce, m[86..^16], m[^16..], text);
            Assert.Equal(2, text[^1]);
            return JsonSerializer.Deserialize<JsonElement>(text[..^1]);
        }
        public void Dispose() => Key.Dispose();
    }

    private async Task<T> PushAsync<T>(Func<PushService, IAppDbContext, Task<T>> work)
    {
        using var scope = _api.Services.CreateScope();
        return await work(scope.ServiceProvider.GetRequiredService<PushService>(), scope.ServiceProvider.GetRequiredService<IAppDbContext>());
    }

    private Task<bool> DeliverAsync(Player p, DateTime at, PushKind kind = PushKind.Land) =>
        PushAsync((push, _) => push.DeliverAsync(new PushMessage(p.Id, kind, "Title", "Body", "/map"), at));

    private int Received(Browser b) => _api.Pushes.Received.Count(r => r.Url == b.Endpoint);

    private static readonly DateTime Noon = new(2027, 3, 1, 12, 0, 0, DateTimeKind.Utc);

    [DatabaseFact]
    public async Task Losing_land_reaches_the_phone()
    {
        using var phone = new Browser();
        var (a, b) = (await _api.JoinAsync(), await _api.JoinAsync());
        int noonHere = (int)(12 * 60 - DateTime.UtcNow.TimeOfDay.TotalMinutes);
        await PutAsync(b, "/api/push/device", phone.Body(noonHere), HttpStatusCode.NoContent);
        var place = new Place();
        await b.WalkAsync(place, HoursAgo(5), Square);
        await a.WalkAsync(place, HoursAgo(4), Square);
        for (int i = 0; i < 100 && Received(phone) == 0; i++) await Task.Delay(50);
        var message = phone.Read(_api.Pushes.Received.Single(r => r.Url == phone.Endpoint).Body);
        Assert.Equal($"{a.Name} took your land", message.GetProperty("title").GetString());
        Assert.StartsWith("/map?base=", message.GetProperty("url").GetString());
    }

    [DatabaseFact]
    public async Task Not_at_night_not_too_often_and_only_what_was_chosen()
    {
        using var phone = new Browser();
        var p = await _api.JoinAsync();
        Assert.False(await DeliverAsync(p, Noon)); // no phone yet
        await PutAsync(p, "/api/push/device", phone.Body(330), HttpStatusCode.NoContent); // India
        Assert.False(await DeliverAsync(p, Noon.AddHours(5)));   // 22:30
        Assert.False(await DeliverAsync(p, Noon.AddHours(-11))); // 06:30
        for (int i = 0; i < 3; i++) Assert.True(await DeliverAsync(p, Noon));
        Assert.False(await DeliverAsync(p, Noon)); // the fourth today
        Assert.True(await DeliverAsync(p, Noon.AddDays(1)));

        await PutAsync(p, "/api/push/choices", new { land = false, friends = true, streak = true, quietHours = false }, HttpStatusCode.NoContent);
        Assert.False(await DeliverAsync(p, Noon.AddDays(2)));
        Assert.True(await DeliverAsync(p, Noon.AddDays(2).AddHours(6), PushKind.Friends)); // 23:30, quiet hours off
        Assert.False((await p.GetAsync("/api/push")).GetProperty("choices").GetProperty("land").GetBoolean());
        Assert.Equal(5, Received(phone));
    }

    [DatabaseFact]
    public async Task A_phone_belongs_to_whoever_signed_in_last_and_is_forgotten_when_gone()
    {
        using var phone = new Browser(); using var old = new Browser("gone");
        var (a, b) = (await _api.JoinAsync(), await _api.JoinAsync());
        await PutAsync(a, "/api/push/device", phone.Body(), HttpStatusCode.NoContent);
        await PutAsync(b, "/api/push/device", phone.Body(), HttpStatusCode.NoContent);
        Assert.False(await DeliverAsync(a, Noon));
        await a.Http.PostAsJsonAsync("/api/push/device/remove", new { endpoint = phone.Endpoint }); // not theirs any more
        Assert.True(await DeliverAsync(b, Noon));
        await b.Http.PostAsJsonAsync("/api/push/device/remove", new { endpoint = phone.Endpoint });
        Assert.False(await DeliverAsync(b, Noon));

        await PutAsync(a, "/api/push/device", old.Body(), HttpStatusCode.NoContent);
        Assert.False(await DeliverAsync(a, Noon)); Assert.False(await DeliverAsync(a, Noon));
        Assert.Equal(1, Received(old));
        await PutAsync(a, "/api/push/device", new { endpoint = "https://localhost/x", p256dh = "x", auth = "y", utcOffsetMinutes = 0 }, HttpStatusCode.BadRequest);
        await PutAsync(a, "/api/push/device", new { endpoint = phone.Endpoint, p256dh = "x", auth = "y", utcOffsetMinutes = 0 }, HttpStatusCode.BadRequest);
    }

    [DatabaseFact]
    public async Task A_streak_reminder_comes_once_and_only_when_it_would_end_tonight()
    {
        using var phone = new Browser();
        var p = await _api.JoinAsync();
        await PutAsync(p, "/api/push/device", phone.Body(), HttpStatusCode.NoContent);
        var day = DateOnly.FromDateTime(Noon);
        async Task<int> RemindAsync(DateTime at, int streak, DateOnly last, DateOnly? rest) => await PushAsync(async (push, db) =>
        {
            var user = (await db.Users.FindAsync(p.Id))!;
            (user.StreakCount, user.LastActivityDate, user.LastRestDay) = (streak, last, rest);
            (await db.PushSettings.FindAsync(p.Id))!.StreakRemindedOn = null;
            await db.SaveChangesAsync();
            int first = (await push.TakeStreakRemindersAsync(at)).Count(m => m.UserId == p.Id);
            Assert.DoesNotContain(await push.TakeStreakRemindersAsync(at), m => m.UserId == p.Id);
            return first;
        });
        var evening = Noon.AddHours(6.5);
        Assert.Equal(1, await RemindAsync(evening, 4, day.AddDays(-1), day.AddDays(-3))); // no rest day left
        Assert.Equal(1, await RemindAsync(evening, 4, day.AddDays(-2), null));            // yesterday was the rest day
        Assert.Equal(0, await RemindAsync(evening, 4, day.AddDays(-1), null));            // a rest day covers today
        Assert.Equal(0, await RemindAsync(evening, 4, day, day.AddDays(-3)));             // walked today
        Assert.Equal(0, await RemindAsync(evening, 4, day.AddDays(-3), null));            // already over
        Assert.Equal(0, await RemindAsync(Noon, 4, day.AddDays(-1), day.AddDays(-3)));    // too early
    }
}
