using FitTerritory.Api.Extensions;
using FitTerritory.Application.Dtos.Friends;
using FitTerritory.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace FitTerritory.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/friends")]
public class FriendsController : ControllerBase
{
    private readonly IFriendService _friends;

    public FriendsController(IFriendService friends) => _friends = friends;

    [HttpGet]
    public async Task<IActionResult> Get([FromQuery] int utcOffsetMinutes = 0)
        => Ok(await _friends.GetAsync(User.GetUserId(), utcOffsetMinutes));

    [HttpGet("ids")]
    public async Task<IActionResult> Ids() => Ok(await _friends.GetIdsAsync(User.GetUserId()));

    [HttpPut("{userId:guid}")]
    [EnableRateLimiting(RateLimits.Social)]
    public async Task<IActionResult> Add(Guid userId) => Ok(await _friends.AddAsync(User.GetUserId(), userId));

    [HttpDelete("{userId:guid}")]
    [EnableRateLimiting(RateLimits.Social)]
    public async Task<IActionResult> Remove(Guid userId)
    {
        await _friends.RemoveAsync(User.GetUserId(), userId);
        return NoContent();
    }

    [HttpPut("{userId:guid}/block")]
    [EnableRateLimiting(RateLimits.Social)]
    public async Task<IActionResult> Block(Guid userId)
    {
        await _friends.BlockAsync(User.GetUserId(), userId);
        return NoContent();
    }

    [HttpDelete("{userId:guid}/block")]
    [EnableRateLimiting(RateLimits.Social)]
    public async Task<IActionResult> Unblock(Guid userId)
    {
        await _friends.UnblockAsync(User.GetUserId(), userId);
        return NoContent();
    }

    // renew: the old link stops working.
    [HttpPost("invite")]
    [EnableRateLimiting(RateLimits.Social)]
    public async Task<IActionResult> Invite([FromQuery] bool renew = false)
        => Ok(await _friends.GetInviteAsync(User.GetUserId(), renew));

    [HttpPost("join")]
    [EnableRateLimiting(RateLimits.Social)]
    public async Task<IActionResult> Join(JoinRequest request)
        => Ok(await _friends.JoinAsync(User.GetUserId(), request.Code));

    // For someone who just opened a link and has no account yet: only the name.
    [AllowAnonymous]
    [HttpGet("invite/{code}")]
    [EnableRateLimiting(RateLimits.Invites)]
    public async Task<IActionResult> Invited(string code)
        => await _friends.FindInviteAsync(code) is { } info ? Ok(info)
            : NotFound(new { error = "This invite link does not work any more." });
}
