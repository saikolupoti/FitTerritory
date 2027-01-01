using System.Threading.Channels;

namespace FitTerritory.Application.Services;

public enum PushKind { Land, Friends, Streak }

public record PushMessage(Guid UserId, PushKind Kind, string Title, string Body, string Url);

// Messages waiting to be delivered. They are extras: every one is also in the app's own list,
// so losing some in a restart or a flood is fine.
public class PushQueue
{
    private readonly Channel<PushMessage> _channel = Channel.CreateBounded<PushMessage>(
        new BoundedChannelOptions(2000) { FullMode = BoundedChannelFullMode.DropOldest });

    public void Add(PushMessage message) => _channel.Writer.TryWrite(message);
    public ChannelReader<PushMessage> Reader => _channel.Reader;
}
