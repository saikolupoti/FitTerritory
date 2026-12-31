using FitTerritory.Application.Interfaces;
using FitTerritory.Api.Extensions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace FitTerritory.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/territories")]
public class TerritoriesController : ControllerBase
{
    private readonly ITerritoryService _territories;

    public TerritoriesController(ITerritoryService territories) => _territories = territories;

    [HttpGet("mine")]
    public async Task<IActionResult> Mine()
        => Ok(await _territories.GetMineAsync(User.GetUserId()));

    [HttpGet("nearby")]
    public async Task<IActionResult> Nearby(
        [FromQuery] double lat,
        [FromQuery] double lng,
        [FromQuery] double radius = 1000)
        => Ok(await _territories.GetNearbyAsync(lat, lng, radius));

    [HttpGet("player/{userId:guid}")]
    public async Task<IActionResult> Player(Guid userId)
    {
        var player = await _territories.GetPlayerAsync(userId);
        return player == null ? NotFound(new { error = "This player was not found." }) : Ok(player);
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> ById(Guid id)
    {
        var t = await _territories.GetByIdAsync(id);
        return t == null ? NotFound() : Ok(t);
    }

    [HttpGet("{id:guid}/history")]
    public async Task<IActionResult> History(Guid id)
        => Ok(await _territories.GetHistoryAsync(id));
}
