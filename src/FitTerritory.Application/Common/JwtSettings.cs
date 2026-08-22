namespace FitTerritory.Application.Common;

public class JwtSettings
{
    public string Secret { get; set; } = default!;
    public string Issuer { get; set; } = "FitTerritory";
    public string Audience { get; set; } = "FitTerritory";
    public int ExpiryDays { get; set; } = 30;
}
