using FitTerritory.Application.Services;

namespace FitTerritory.Api.Extensions;

// Delivers notifications in the background and looks for streaks that end tonight.
// Nothing here may stop the app, so every failure is only logged.
public class PushWorker : BackgroundService
{
    private static readonly TimeSpan Look = TimeSpan.FromMinutes(15);

    private readonly PushQueue _queue;
    private readonly IServiceScopeFactory _scopes;
    private readonly ILogger<PushWorker> _logger;

    public PushWorker(PushQueue queue, IServiceScopeFactory scopes, ILogger<PushWorker> logger)
    {
        _queue = queue;
        _scopes = scopes;
        _logger = logger;
    }

    protected override Task ExecuteAsync(CancellationToken stop) => Task.WhenAll(DeliverAsync(stop), RemindAsync(stop));

    private async Task DeliverAsync(CancellationToken stop)
    {
        await foreach (var message in _queue.Reader.ReadAllAsync(stop))
            await TryAsync(async push => await push.DeliverAsync(message, DateTime.UtcNow, stop));
    }

    private async Task RemindAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(Look);
        while (await timer.WaitForNextTickAsync(stop))
            await TryAsync(async push =>
            {
                foreach (var message in await push.TakeStreakRemindersAsync(DateTime.UtcNow, stop)) _queue.Add(message);
            });
    }

    private async Task TryAsync(Func<PushService, Task> work)
    {
        try
        {
            using var scope = _scopes.CreateScope();
            await work(scope.ServiceProvider.GetRequiredService<PushService>());
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogWarning(ex, "A notification could not be delivered.");
        }
    }
}
