using System.Text;

namespace FitTerritory.Application.Common;

public class JwtSettings
{
    // Published in this repository, so anyone could forge tokens signed with it.
    private const string DevelopmentSecretPrefix = "dev-only-";

    // See SessionGuard. Tokens from before this existed have none, which counts as 0.
    public const string VersionClaim = "ver";

    public string Secret { get; set; } = "";
    public string Issuer { get; set; } = "FitTerritory";
    public string Audience { get; set; } = "FitTerritory";
    public int ExpiryDays { get; set; } = 30;

    // Refuse to start with a missing, short or publicly known signing key.
    public void EnsureSecure(bool allowDevelopmentSecret)
    {
        if (Encoding.UTF8.GetByteCount(Secret) < 32)
            throw new InvalidOperationException(
                "Jwt:Secret must be at least 32 bytes. Set the Jwt__Secret environment variable to a long random value.");
        if (!allowDevelopmentSecret && Secret.StartsWith(DevelopmentSecretPrefix, StringComparison.Ordinal))
            throw new InvalidOperationException(
                "Jwt:Secret is the public development key. Set the Jwt__Secret environment variable to a private random value.");
    }
}
