using FitTerritory.Application.Services;

namespace FitTerritory.Api.Extensions;

// Delivers notifications in the background, looks for streaks that end tonight and for land
// whose owner stopped walking.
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

    protected override Task ExecuteAsync(CancellationToken stop) => Task.WhenAll(DeliverAsync(stop), RemindAsync(stop), FadeAsync(stop));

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

    // Soon after every start too, because the host may put an idle server to sleep.
    private async Task FadeAsync(CancellationToken stop)
    {
        await Task.Delay(TimeSpan.FromMinutes(1), stop);
        using var timer = new PeriodicTimer(TimeSpan.FromHours(1));
        do
        {
            try
            {
                using var scope = _scopes.CreateScope();
                var (told, freed) = await scope.ServiceProvider.GetRequiredService<LandFade>().RunAsync(DateTime.UtcNow, stop);
                if (told + freed > 0) _logger.LogInformation("Land fading: {Told} players told, land of {Freed} freed.", told, freed);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogWarning(ex, "Fading land could not be checked.");
            }
        } while (await timer.WaitForNextTickAsync(stop));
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
