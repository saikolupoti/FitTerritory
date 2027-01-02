using FitTerritory.Application.Dtos.Activities;
using FitTerritory.Application.Interfaces;
using FitTerritory.Application.Common;
using FitTerritory.Api.Extensions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace FitTerritory.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/activities")]
[EnableRateLimiting(RateLimits.Activities)]
public class ActivitiesController : ControllerBase
{
    private const long MaxUploadBytes = 12 * 1024 * 1024; // ~50,000 points

    private readonly IActivityService _activities;
    private readonly ActivitySettings _settings;
    private readonly TerritorySettings _territory;

    public ActivitiesController(IActivityService activities,
        IOptions<ActivitySettings> settings, IOptions<TerritorySettings> territory)
    {
        _activities = activities;
        _settings = settings.Value;
        _territory = territory.Value;
    }

    [HttpGet("rules")]
    public IActionResult Rules() => Ok(new
    {
        _settings.MinClaimDistanceMeters,
        _settings.AllowMockActivities,
        _settings.MaxAccuracyMeters,
        _settings.VehicleSpeedMps,
        _settings.SpeedWindowSeconds,
        _settings.MaxJumpSpeedMps,
        _settings.RouteGapSeconds,
        _settings.RouteGapMeters,
        _territory.HiddenRadiusMeters,
        _territory.GiantLoopSqM
    });

    [HttpGet("summary")]
    public async Task<IActionResult> Summary([FromQuery] DateTimeOffset from, [FromQuery] DateTimeOffset to)
        => Ok(await _activities.GetSummaryAsync(User.GetUserId(), from, to));

    [HttpPost("start")]
    public async Task<IActionResult> Start(StartActivityRequest request)
    {
        var activityId = await _activities.StartAsync(User.GetUserId(), request);
        return Ok(new { activityId });
    }

    [HttpPost("{id:guid}/points")]
    [RequestSizeLimit(MaxUploadBytes)]
    public async Task<IActionResult> UploadPoints(Guid id, UploadPointsRequest request)
    {
        await _activities.AddPointsAsync(User.GetUserId(), id, request);
        return NoContent();
    }

    [HttpPut("{id:guid}/points")]
    [RequestSizeLimit(MaxUploadBytes)]
    public async Task<IActionResult> ReplacePoints(Guid id, UploadPointsRequest request)
    {
        await _activities.AddPointsAsync(User.GetUserId(), id, request, replace: true);
        return NoContent();
    }

    [HttpPost("{id:guid}/complete")]
    public async Task<IActionResult> Complete(
        Guid id, [FromQuery] int utcOffsetMinutes = 0, [FromQuery] int pausedSeconds = 0)
        => Ok(await _activities.CompleteAsync(User.GetUserId(), id, utcOffsetMinutes, pausedSeconds));

    [HttpGet("mine")]
    public async Task<IActionResult> Mine([FromQuery] int limit = 50)
        => Ok(await _activities.GetMineAsync(User.GetUserId(), limit));
}
