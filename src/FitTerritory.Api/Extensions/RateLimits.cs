using System.Globalization;
using System.Threading.RateLimiting;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.AspNetCore.RateLimiting;

namespace FitTerritory.Api.Extensions;

// Per-minute request limits (configurable under "RateLimits").
public static class RateLimits
{
    public const string Auth = "auth";             // per client IP: password guessing, mass sign-up
    public const string Activities = "activities"; // per user: upload floods

    public static IServiceCollection AddApiRateLimits(
        this IServiceCollection services, IConfiguration configuration)
    {
        int authLimit = configuration.GetValue("RateLimits:AuthPerMinute", 20);
        int activityLimit = configuration.GetValue("RateLimits:ActivitiesPerMinute", 120);

        return services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.OnRejected = async (context, ct) =>
            {
                if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var wait))
                    context.HttpContext.Response.Headers.RetryAfter =
                        ((int)Math.Ceiling(wait.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
                await context.HttpContext.Response.WriteAsJsonAsync(
                    new { error = "Too many requests. Wait a minute and try again." }, ct);
            };
            options.AddPolicy(Auth, http => PerMinute(ClientIp(http), authLimit));
            options.AddPolicy(Activities, http => PerMinute(
                http.User.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? ClientIp(http), activityLimit));
        });
    }

    private static string ClientIp(HttpContext http) =>
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown";

    private static RateLimitPartition<string> PerMinute(string key, int limit) =>
        RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = limit,
            Window = TimeSpan.FromMinutes(1)
        });
}
