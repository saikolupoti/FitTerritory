using FitTerritory.Api.Extensions;
using FitTerritory.Application.Dtos.Push;
using FitTerritory.Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace FitTerritory.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/push")]
[EnableRateLimiting(RateLimits.Social)]
public class PushController : ControllerBase
{
    private readonly PushService _push;

    public PushController(PushService push) => _push = push;

    [HttpGet]
    public async Task<IActionResult> Get() => Ok(await _push.GetAsync(User.GetUserId()));

    [HttpPut("choices")]
    public async Task<IActionResult> Save(PushChoices choices)
    {
        await _push.SaveAsync(User.GetUserId(), choices);
        return NoContent();
    }

    [HttpPut("device")]
    public async Task<IActionResult> Subscribe(SubscribeRequest request)
    {
        await _push.SubscribeAsync(User.GetUserId(), request);
        return NoContent();
    }

    [HttpPost("device/remove")]
    public async Task<IActionResult> Unsubscribe(UnsubscribeRequest request)
    {
        await _push.UnsubscribeAsync(User.GetUserId(), request.Endpoint);
        return NoContent();
    }
}
