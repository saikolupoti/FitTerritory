using System.Net;
using System.Net.Http.Headers;
using FitTerritory.Application.Common;
using FitTerritory.Domain.Entities;

namespace FitTerritory.Application.Services;

// Hands one encrypted message to the push service of the person's browser.
public class WebPushClient
{
    // The address comes from the browser, so the server only ever calls the known services.
    private static readonly string[] Hosts =
        ["fcm.googleapis.com", "android.googleapis.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

    private readonly HttpClient _http;
    public WebPushClient(HttpClient http) => _http = http;

    public static bool IsKnown(string endpoint) =>
        Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps
        && uri.IsDefaultPort && uri.UserInfo.Length == 0
        && Hosts.Any(h => h[0] == '.' ? uri.Host.EndsWith(h, StringComparison.OrdinalIgnoreCase)
            : uri.Host.Equals(h, StringComparison.OrdinalIgnoreCase));

    // Gone: the person removed the permission or the browser, so forget this subscription.
    public async Task<(bool Sent, bool Gone)> SendAsync(
        PushSubscription to, byte[] message, PushKey key, string contact, TimeSpan keep, CancellationToken ct = default)
    {
        if (!IsKnown(to.Endpoint)) return (false, true);
        var endpoint = new Uri(to.Endpoint);
        using var request = new HttpRequestMessage(HttpMethod.Post, endpoint);
        request.Content = new ByteArrayContent(WebPushCrypto.Encrypt(message, to.P256dh, to.Auth));
        request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        request.Content.Headers.ContentEncoding.Add("aes128gcm");
        request.Headers.TryAddWithoutValidation("TTL", ((int)keep.TotalSeconds).ToString());
        request.Headers.TryAddWithoutValidation("Authorization",
            WebPushCrypto.Authorization(endpoint, contact, key.PublicKey, key.PrivateKey, DateTime.UtcNow));
        using var response = await _http.SendAsync(request, ct);
        return (response.IsSuccessStatusCode, response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone);
    }
}
