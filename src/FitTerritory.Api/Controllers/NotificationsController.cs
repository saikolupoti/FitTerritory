using FitTerritory.Api.Extensions;
using FitTerritory.Application.Interfaces;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace FitTerritory.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/notifications")]
public class NotificationsController : ControllerBase
{
    private readonly INotificationService _notifications;

    public NotificationsController(INotificationService notifications)
        => _notifications = notifications;

    [HttpGet]
    public async Task<IActionResult> Mine([FromQuery] bool unreadOnly = false)
        => Ok(await _notifications.GetMineAsync(User.GetUserId(), unreadOnly));

    [HttpPut("{id:guid}/read")]
    public async Task<IActionResult> MarkRead(Guid id)
    {
        var ok = await _notifications.MarkReadAsync(User.GetUserId(), id);
        return ok ? NoContent() : NotFound();
    }

    [HttpPut("read-all")]
    public async Task<IActionResult> MarkAllRead()
    {
        var count = await _notifications.MarkAllReadAsync(User.GetUserId());
        return Ok(new { updated = count });
    }
}
