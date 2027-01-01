namespace FitTerritory.Domain.Entities;

// How often one player took land from another. Kept separately because a base's own history
// disappears with the base.
public class RivalScore
{
    public Guid WinnerId { get; set; }
    public Guid LoserId { get; set; }
    public int Count { get; set; }

    // The latest time: when, what the land was called, and the winner's base it became part of.
    public DateTime LastAt { get; set; }
    public string? LastBaseName { get; set; }
    public Guid? LastTerritoryId { get; set; }
}
