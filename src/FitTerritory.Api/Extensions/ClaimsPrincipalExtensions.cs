using System.Security.Claims;
using System.IdentityModel.Tokens.Jwt;

namespace FitTerritory.Api.Extensions;

public static class ClaimsPrincipalExtensions
{
    public static Guid GetUserId(this ClaimsPrincipal user)
    {
        var id = user.FindFirstValue(JwtRegisteredClaimNames.Sub)
                 ?? user.FindFirstValue(ClaimTypes.NameIdentifier)
                 ?? throw new UnauthorizedAccessException("Missing user id claim.");
        return Guid.Parse(id);
    }
}
