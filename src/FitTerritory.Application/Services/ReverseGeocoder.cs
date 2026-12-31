using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using FitTerritory.Application.Interfaces;

namespace FitTerritory.Application.Services;

/// <summary>
/// Free reverse geocoding via OpenStreetMap Nominatim (no API key, no cost).
/// Answers are cached per ~1km cell and failures fall back to null so a walk is
/// never blocked by geocoding. Respect Nominatim usage policy: low volume + a
/// descriptive User-Agent (configured where the HttpClient is registered).
/// </summary>
public class ReverseGeocoder : IReverseGeocoder
{
    private readonly HttpClient _http;
    private static readonly ConcurrentDictionary<string, string?> Cache = new();

    // Address fields to try, most-specific first.
    private static readonly string[] Fields =
        { "city", "town", "municipality", "village", "suburb", "county", "state_district", "state" };

    public ReverseGeocoder(HttpClient http) => _http = http;

    public async Task<string?> CityAsync(double lat, double lng, CancellationToken ct = default)
    {
        string key = $"{Math.Round(lat, 2)},{Math.Round(lng, 2)}";
        if (Cache.TryGetValue(key, out var cached)) return cached;

        try
        {
            string url =
                $"reverse?format=jsonv2&zoom=10&addressdetails=1" +
                $"&lat={lat.ToString(CultureInfo.InvariantCulture)}" +
                $"&lon={lng.ToString(CultureInfo.InvariantCulture)}";

            using var resp = await _http.GetAsync(url, ct);
            if (!resp.IsSuccessStatusCode) return null;

            await using var stream = await resp.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);

            if (!doc.RootElement.TryGetProperty("address", out var addr) ||
                addr.ValueKind != JsonValueKind.Object)
                return Store(key, null);

            foreach (var f in Fields)
                if (addr.TryGetProperty(f, out var v) && v.ValueKind == JsonValueKind.String)
                {
                    var name = v.GetString();
                    if (!string.IsNullOrWhiteSpace(name)) return Store(key, name);
                }

            return Store(key, null);
        }
        catch
        {
            // Not cached: a brief outage must not hide this area's city for good.
            return null;
        }
    }

    private static string? Store(string key, string? value)
    {
        Cache[key] = value;
        return value;
    }
}
