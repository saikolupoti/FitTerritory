namespace FitTerritory.Application.Interfaces;

// Resolves a human city/town name from coordinates. Implementations must degrade
// gracefully (return null on failure) so activity completion is never blocked.
public interface IReverseGeocoder
{
    Task<string?> CityAsync(double lat, double lng, CancellationToken ct = default);
}
