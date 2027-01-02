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

    public const string Social = "social";         // per user: friend requests, names, notification choices
    public const string Invites = "invites";       // per client IP: guessing invite links

    public const string Errors = "errors";         // per client IP: reports from a broken app

    public static IServiceCollection AddApiRateLimits(
        this IServiceCollection services, IConfiguration configuration)
    {
        int authLimit = configuration.GetValue("RateLimits:AuthPerMinute", 20);
        int activityLimit = configuration.GetValue("RateLimits:ActivitiesPerMinute", 120);

        int socialLimit = configuration.GetValue("RateLimits:SocialPerMinute", 40);
        int inviteLimit = configuration.GetValue("RateLimits:InvitesPerMinute", 30);

        int errorLimit = configuration.GetValue("RateLimits:ErrorsPerMinute", 10);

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
            options.AddPolicy(Activities, http => PerMinute(UserOrIp(http), activityLimit));
            options.AddPolicy(Social, http => PerMinute(UserOrIp(http), socialLimit));
            options.AddPolicy(Errors, http => PerMinute(ClientIp(http), errorLimit));
            options.AddPolicy(Invites, http => PerMinute(ClientIp(http), inviteLimit));
        });
    }

    private static string UserOrIp(HttpContext http) =>
        http.User.FindFirstValue(JwtRegisteredClaimNames.Sub) ?? ClientIp(http);

    private static string ClientIp(HttpContext http) =>
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown";

    private static RateLimitPartition<string> PerMinute(string key, int limit) =>
        RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = limit,
            Window = TimeSpan.FromMinutes(1)
        });
}
