namespace FitTerritory.Application.Dtos.Push;

public record PushChoices(bool Land, bool Friends, bool Streak, bool QuietHours);
public record PushInfo(string PublicKey, PushChoices Choices);
public record SubscribeRequest(string Endpoint, string P256dh, string Auth, int UtcOffsetMinutes);
public record UnsubscribeRequest(string Endpoint);
