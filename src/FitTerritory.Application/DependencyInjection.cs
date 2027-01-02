using FitTerritory.Application.Interfaces;
using FitTerritory.Application.Services;
using Microsoft.Extensions.DependencyInjection;

namespace FitTerritory.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<IActivityService, ActivityService>();
        services.AddScoped<ITerritoryService, TerritoryService>();
        services.AddScoped<INotificationService, NotificationService>();
        services.AddScoped<ILeaderboardService, LeaderboardService>();
        services.AddScoped<IProgressService, ProgressService>();
        services.AddScoped<IJwtTokenGenerator, JwtTokenGenerator>();
        services.AddSingleton<IGeoService, GeoService>();
        services.AddSingleton<PrivacyZones>();
        services.AddScoped<OldBasePrivacy>();
        services.AddScoped<LandFade>();
        services.AddScoped<IFriendService, FriendService>();
        services.AddScoped<PushService>();
        services.AddSingleton<PushQueue>();
        services.AddScoped<IAccountService, AccountService>();
        services.AddSingleton<SessionGuard>();
        services.AddSingleton<MailQueue>();
        services.AddSingleton<ErrorReporter>();
        return services;
    }
}
