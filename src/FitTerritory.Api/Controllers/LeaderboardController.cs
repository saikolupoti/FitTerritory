using FitTerritory.Api.Extensions;
using FitTerritory.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace FitTerritory.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/leaderboard")]
public class LeaderboardController : ControllerBase
{
    private readonly ILeaderboardService _leaderboard;

    public LeaderboardController(ILeaderboardService leaderboard)
        => _leaderboard = leaderboard;

    // GET /api/leaderboard?metric=points|distance|bases&scope=global|city&city=&limit=20
    [HttpGet]
    public async Task<IActionResult> Get(
        [FromQuery] string metric = "points",
        [FromQuery] string scope = "global",
        [FromQuery] string? city = null,
        [FromQuery] int limit = 20)
        => Ok(await _leaderboard.GetAsync(metric, scope, city, User.GetUserId(), limit));
}
