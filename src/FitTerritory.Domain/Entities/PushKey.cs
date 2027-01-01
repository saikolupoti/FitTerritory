namespace FitTerritory.Domain.Entities;

// The key pair that proves to browsers' push services that messages come from this app.
// Made once: with a new pair every existing subscription would stop working.
public class PushKey
{
    public int Id { get; set; }
    public string PublicKey { get; set; } = default!;
    public string PrivateKey { get; set; } = default!;
}
