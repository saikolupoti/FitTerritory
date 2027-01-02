using System.Text.Json;
using FitTerritory.Application.Common;
using FitTerritory.Application.Services;

namespace FitTerritory.Api.Middleware;

public class ExceptionHandlingMiddleware
{
    private readonly RequestDelegate _next;
    private readonly ILogger<ExceptionHandlingMiddleware> _logger;
    private readonly ErrorReporter _errors;

    public ExceptionHandlingMiddleware(
        RequestDelegate next, ILogger<ExceptionHandlingMiddleware> logger, ErrorReporter errors)
    {
        _next = next;
        _logger = logger;
        _errors = errors;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await _next(context);
        }
        catch (AppException ex)
        {
            await WriteError(context, StatusCodes.Status400BadRequest, ex.Message);
        }
        catch (BadHttpRequestException ex)
        {
            // Malformed or oversized request bodies.
            await WriteError(context, ex.StatusCode, "The request could not be read or is too large.");
        }
        catch (UnauthorizedAccessException ex)
        {
            await WriteError(context, StatusCodes.Status401Unauthorized, ex.Message);
        }
        catch (Exception ex) when (!context.Response.HasStarted)
        {
            _logger.LogError(ex, "Unhandled exception");
            if (!context.RequestAborted.IsCancellationRequested) Tell(context, ex); // not when they just left
            await WriteError(context, StatusCodes.Status500InternalServerError, "An unexpected error occurred.");
        }
    }

    private static readonly Dictionary<string, string> Places = new()
    {
        ["POST api/activities/{id:guid}/complete"] = "saving a walk",
        ["PUT api/activities/{id:guid}/points"] = "uploading a walk",
        ["POST api/auth/login"] = "signing in",
        ["POST api/auth/register"] = "creating an account"
    };

    private void Tell(HttpContext context, Exception ex)
    {
        var route = $"{context.Request.Method} {(context.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText ?? "unknown address"}";
        var cause = ex.GetBaseException();
        var line = ex.StackTrace?.Split('\n').FirstOrDefault(l => l.Contains("FitTerritory."))?.Trim().Split(" in ")[0];
        Guid? user = Guid.TryParse(context.User.FindFirst("sub")?.Value, out var id) ? id : null;
        _errors.Report(Places.GetValueOrDefault(route, route), $"{cause.GetType().Name}: {cause.Message}", line, user,
            fromApp: false, DateTime.UtcNow);
    }

    private static async Task WriteError(HttpContext context, int statusCode, string message)
    {
        context.Response.StatusCode = statusCode;
        context.Response.ContentType = "application/json";
        var payload = JsonSerializer.Serialize(new { error = message });
        await context.Response.WriteAsync(payload);
    }
}
