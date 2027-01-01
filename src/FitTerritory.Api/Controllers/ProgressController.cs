using FitTerritory.Api.Extensions;
using FitTerritory.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace FitTerritory.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/progress")]
public class ProgressController : ControllerBase
{
    private readonly IProgressService _progress;

    public ProgressController(IProgressService progress) => _progress = progress;

    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] int utcOffsetMinutes = 0)
        => Ok(await _progress.GetAsync(User.GetUserId(), utcOffsetMinutes));

    [HttpGet("weekly-group")]
    public async Task<IActionResult> WeeklyGroup([FromQuery] int utcOffsetMinutes = 0)
        => Ok(await _progress.GetWeeklyGroupAsync(User.GetUserId(), utcOffsetMinutes));
}
