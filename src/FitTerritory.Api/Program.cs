using System.Text;
using FitTerritory.Api.Middleware;
using FitTerritory.Application;
using FitTerritory.Application.Common;
using FitTerritory.Application.Interfaces;
using FitTerritory.Application.Services;
using FitTerritory.Infrastructure;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);

// Bind settings
builder.Services.Configure<JwtSettings>(builder.Configuration.GetSection("Jwt"));
builder.Services.Configure<ActivitySettings>(builder.Configuration.GetSection("Activity"));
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

builder.Services.AddControllers();
builder.Services.AddOpenApi();

// Allow the local web app (Vite dev server) to call the API from the browser.
const string WebCors = "web";
builder.Services.AddCors(options =>
    options.AddPolicy(WebCors, policy => policy
        .WithOrigins("http://localhost:5173", "http://127.0.0.1:5173")
        .AllowAnyHeader()
        .AllowAnyMethod()));

// JWT authentication
var jwt = builder.Configuration.GetSection("Jwt").Get<JwtSettings>()!;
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
    });
builder.Services.AddAuthorization();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    // Interactive API testing UI at /scalar/v1
    app.MapScalarApiReference();
}

app.UseMiddleware<ExceptionHandlingMiddleware>();

app.UseCors(WebCors);

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

app.Run();
