namespace FitTerritory.Domain.Entities;

// Two players who are friends, or one asking the other. One row per pair: the ids are kept in order.
public class Friendship
{
    public Guid LowId { get; set; }
    public Guid HighId { get; set; }

    public Guid RequestedById { get; set; }
    public DateTime CreatedAt { get; set; }

    // Null while it is only a request.
    public DateTime? AcceptedAt { get; set; }

    // A declined request is kept, so asking again does not notify the other player again.
    public DateTime? DeclinedAt { get; set; }
}
