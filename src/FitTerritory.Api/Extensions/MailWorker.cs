using FitTerritory.Application.Services;

namespace FitTerritory.Api.Extensions;

// Sends waiting emails and gathers errors for the owner. A failure here is only logged: telling
// the owner that email is broken by email would go round in circles.
public class MailWorker : BackgroundService
{
    private readonly MailQueue _queue;
    private readonly ErrorReporter _errors;
    private readonly IServiceScopeFactory _scopes;
    private readonly ILogger<MailWorker> _logger;

    public MailWorker(MailQueue queue, ErrorReporter errors, IServiceScopeFactory scopes, ILogger<MailWorker> logger)
    {
        _queue = queue;
        _errors = errors;
        _scopes = scopes;
        _logger = logger;
    }

    protected override Task ExecuteAsync(CancellationToken stop) => Task.WhenAll(SendAsync(stop), GatherAsync(stop));

    private async Task SendAsync(CancellationToken stop)
    {
        await foreach (var mail in _queue.Reader.ReadAllAsync(stop))
        {
            for (int attempt = 1; attempt <= 3; attempt++)
            {
                try
                {
                    using var scope = _scopes.CreateScope();
                    await scope.ServiceProvider.GetRequiredService<MailClient>().SendAsync(mail, stop);
                    break;
                }
                catch (Exception ex) when (!stop.IsCancellationRequested)
                {
                    bool again = attempt < 3 && MailClient.WorthRetrying(ex);
                    _logger.LogWarning("An email could not be sent{Next}: {Reason}", again ? ", trying again" : "", ex.Message);
                    if (!again) break;
                    await Task.Delay(TimeSpan.FromSeconds(2 * attempt), stop);
                }
            }
        }
    }

    private async Task GatherAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(30));
        while (await timer.WaitForNextTickAsync(stop))
            foreach (var mail in _errors.Take(DateTime.UtcNow)) _queue.Add(mail);
    }
}
