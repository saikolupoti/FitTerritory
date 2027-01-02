using System.IO.Compression;
using System.Text;
using FitTerritory.Api.Extensions;
using FitTerritory.Api.Middleware;
using FitTerritory.Application;
using FitTerritory.Application.Common;
using FitTerritory.Application.Interfaces;
using FitTerritory.Application.Services;
using FitTerritory.Infrastructure;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);

// Hosting platforms (Render, Railway, etc.) inject the port to listen on via $PORT.
var port = Environment.GetEnvironmentVariable("PORT");
if (!string.IsNullOrWhiteSpace(port))
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");

// Bind settings
builder.Services.Configure<JwtSettings>(builder.Configuration.GetSection("Jwt"));
builder.Services.Configure<ActivitySettings>(builder.Configuration.GetSection("Activity"));
builder.Services.PostConfigure<ActivitySettings>(settings =>
{
    if (!builder.Environment.IsDevelopment())
        settings.AllowMockActivities = false;
});
builder.Services.Configure<EmailSettings>(builder.Configuration.GetSection("Email"));
builder.Services.Configure<TerritorySettings>(builder.Configuration.GetSection("Territory"));

// Application + Infrastructure services
builder.Services.AddInfrastructure(builder.Configuration);
builder.Services.AddApplication();

// Free reverse geocoding (OpenStreetMap Nominatim). A descriptive User-Agent is
// required by their usage policy; short timeout so a walk is never blocked.
builder.Services.AddHttpClient<IReverseGeocoder, ReverseGeocoder>(c =>
{
    c.BaseAddress = new Uri("https://nominatim.openstreetmap.org/");
    c.DefaultRequestHeaders.UserAgent.ParseAdd("FitTerritory/1.0 (personal fitness project)");
    c.Timeout = TimeSpan.FromSeconds(4);
});

// Web push: see WebPushClient. Never follow a redirect to an address that was not checked.
builder.Services.AddHttpClient<WebPushClient>(c => c.Timeout = TimeSpan.FromSeconds(10))
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddHostedService<PushWorker>();
builder.Services.AddHttpClient<MailClient>(c => c.Timeout = TimeSpan.FromSeconds(15));
builder.Services.AddHostedService<MailWorker>();

builder.Services.AddControllers();

// Safe over HTTPS here: the token travels in a header the browser never attaches
// by itself, so another site cannot trigger signed-in responses to probe their size.
builder.Services.AddResponseCompression(options => options.EnableForHttps = true);
builder.Services.Configure<BrotliCompressionProviderOptions>(o => o.Level = CompressionLevel.Optimal);
builder.Services.Configure<GzipCompressionProviderOptions>(o => o.Level = CompressionLevel.Optimal);
builder.Services.AddOpenApi();

// Allow the local web app to call the API from the browser. In Development we
// accept any origin so the app also works from a phone at the laptop's LAN IP
// (JWT is sent in the Authorization header, so no credentials/cookies needed).
const string WebCors = "web";
builder.Services.AddCors(options =>
    options.AddPolicy(WebCors, policy =>
    {
        if (builder.Environment.IsDevelopment())
            policy.SetIsOriginAllowed(_ => true).AllowAnyHeader().AllowAnyMethod();
        else
            policy.WithOrigins("http://localhost:5173", "http://127.0.0.1:5173")
                  .AllowAnyHeader().AllowAnyMethod();
    }));

// JWT authentication
var jwt = builder.Configuration.GetSection("Jwt").Get<JwtSettings>() ?? new JwtSettings();
jwt.EnsureSecure(allowDevelopmentSecret: builder.Environment.IsDevelopment());
builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.MapInboundClaims = false; // keep "sub" claim as-is
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = jwt.Issuer,
            ValidateAudience = true,
            ValidAudience = jwt.Audience,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Secret)),
            ValidateLifetime = true
        };
        // A new password or a deleted account ends older sign-ins. A database problem here is an
        // error like any other, not a reason to sign people out.
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = async context =>
            {
                var services = context.HttpContext.RequestServices;
                var version = context.Principal!.FindFirst(JwtSettings.VersionClaim)?.Value;
                if (!await services.GetRequiredService<SessionGuard>().AllowsAsync(
                        services.GetRequiredService<IAppDbContext>(), context.Principal.GetUserId(),
                        int.TryParse(version, out var number) ? number : 0))
                    context.Fail("This sign-in has ended.");
            }
        };
    });
builder.Services.AddAuthorization();
builder.Services.AddApiRateLimits(builder.Configuration);

var app = builder.Build();

// Apply any pending EF Core migrations on startup so a fresh cloud database
// (and its PostGIS extension) is created automatically on first deploy.
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider
        .GetRequiredService<FitTerritory.Infrastructure.Data.AppDbContext>();
    db.Database.Migrate();

    // Optional one-time job (see OldBasePrivacy). A failure changes nothing and must not stop the app.
    var trim = scope.ServiceProvider.GetRequiredService<IOptions<TerritorySettings>>().Value.TrimOldBases;
    if (trim is "preview" or "apply")
    {
        try
        {
            var report = await scope.ServiceProvider.GetRequiredService<OldBasePrivacy>().RunAsync(trim == "apply");
            app.Logger.LogInformation("Privacy trim of old bases ({Mode}): {Report}", trim, report);
        }
        catch (Exception ex)
        {
            app.Logger.LogError(ex, "Privacy trim of old bases failed. No base was changed.");
        }
    }
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    // Interactive API testing UI at /scalar/v1
    app.MapScalarApiReference();
}

app.UseResponseCompression(); // before anything that writes a response
app.UseMiddleware<ExceptionHandlingMiddleware>();

app.UseCors(WebCors);

// Serve the compiled React app (copied into wwwroot) from the same origin as the
// API, so no CORS or separate frontend host is needed in production.
app.UseDefaultFiles();
var webFiles = new StaticFileOptions
{
    OnPrepareResponse = context =>
    {
        // Built files have a new name whenever they change, so browsers can keep them. Everything
        // else, above all index.html, is checked on each visit to pick up a new version.
        bool built = context.Context.Request.Path.StartsWithSegments("/assets");
        context.Context.Response.Headers.CacheControl = built ? "public, max-age=31536000, immutable" : "no-cache";
    }
};
app.UseStaticFiles(webFiles);

app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter(); // after authentication: activity limits are per user

app.MapControllers();

// Client-side routes (e.g. /record, /bases) fall back to the SPA entry point.
app.MapFallbackToFile("index.html", webFiles);

app.Run();
