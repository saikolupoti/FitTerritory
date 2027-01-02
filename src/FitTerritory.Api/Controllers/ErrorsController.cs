using FitTerritory.Api.Extensions;
using FitTerritory.Application.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace FitTerritory.Api.Controllers;

public record AppErrorReport(string? Page, string? Message, string? Line);

// The app tells us when a screen breaks. Open to everyone, because sign-in can break too.
[ApiController]
[Route("api/errors")]
public class ErrorsController : ControllerBase
{
    private readonly ErrorReporter _errors;
    private readonly ILogger<ErrorsController> _logger;

    public ErrorsController(ErrorReporter errors, ILogger<ErrorsController> logger)
    {
        _errors = errors;
        _logger = logger;
    }

    [HttpPost]
    [EnableRateLimiting(RateLimits.Errors)]
    [RequestSizeLimit(8 * 1024)]
    public IActionResult Report(AppErrorReport report)
    {
        // Cleaned before logging too: the text comes from outside.
        var (page, message, line) = (ErrorReporter.Clean(report.Page ?? "", 80),
            ErrorReporter.Clean(report.Message ?? "", 300), ErrorReporter.Clean(report.Line ?? "", 200));
        if (message.Length == 0) return NoContent();
        _logger.LogWarning("The app reported an error on {Page}: {Message} {Line}", page, message, line);
        _errors.Report(page, message, line, User.Identity?.IsAuthenticated == true ? User.GetUserId() : null,
            fromApp: true, DateTime.UtcNow);
        return NoContent();
    }
}
