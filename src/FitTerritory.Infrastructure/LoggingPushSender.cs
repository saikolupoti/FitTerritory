using FitTerritory.Application.Interfaces;
using Microsoft.Extensions.Logging;

namespace FitTerritory.Infrastructure;

// Default no-cost push sender: logs instead of calling a real provider.
// Swap for a Firebase Cloud Messaging implementation (same interface) when
// you're ready to deliver real device pushes. Never throws, by contract.
public class LoggingPushSender : IPushSender
{
    private readonly ILogger<LoggingPushSender> _logger;

    public LoggingPushSender(ILogger<LoggingPushSender> logger) => _logger = logger;

    public Task SendAsync(
        string deviceToken, string title, string body,
        IReadOnlyDictionary<string, string>? data = null)
    {
        _logger.LogInformation(
            "[PUSH] token={TokenPrefix}… title=\"{Title}\" body=\"{Body}\"",
            deviceToken.Length > 8 ? deviceToken[..8] : deviceToken, title, body);
        return Task.CompletedTask;
    }
}
