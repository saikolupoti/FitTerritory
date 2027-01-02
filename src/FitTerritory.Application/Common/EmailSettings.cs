namespace FitTerritory.Application.Common;

// Emails go through Brevo's web API: free Render servers cannot use ordinary mail ports.
// Without a key and a sender address nothing is sent and "Forgot password?" stays hidden.
public class EmailSettings
{
    public string ApiKey { get; set; } = "";

    // Must belong to a domain that is set up in Brevo.
    public string From { get; set; } = "";

    // Who hears about errors. Empty: errors are only logged.
    public string OwnerAddress { get; set; } = "";

    public bool Enabled => ApiKey.Length > 0 && From.Length > 0;
    public bool TellsOwner => Enabled && OwnerAddress.Length > 0;
}
