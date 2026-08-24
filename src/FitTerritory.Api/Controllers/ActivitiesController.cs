using FitTerritory.Application.Dtos.Activities;
using FitTerritory.Application.Interfaces;
using FitTerritory.Api.Extensions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace FitTerritory.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/activities")]
public class ActivitiesController : ControllerBase
{
    private readonly IActivityService _activities;

    public ActivitiesController(IActivityService activities) => _activities = activities;

    [HttpPost("start")]
    public async Task<IActionResult> Start(StartActivityRequest request)
    {
        var activityId = await _activities.StartAsync(User.GetUserId(), request);
        return Ok(new { activityId });
    }

    [HttpPost("{id:guid}/points")]
    public async Task<IActionResult> UploadPoints(Guid id, UploadPointsRequest request)
    {
        await _activities.AddPointsAsync(User.GetUserId(), id, request);
        return NoContent();
    }

    [HttpPost("{id:guid}/complete")]
    public async Task<IActionResult> Complete(Guid id)
        => Ok(await _activities.CompleteAsync(User.GetUserId(), id));

    [HttpGet("mine")]
    public async Task<IActionResult> Mine([FromQuery] int limit = 50)
        => Ok(await _activities.GetMineAsync(User.GetUserId(), limit));
}
