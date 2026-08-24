namespace FitTerritory.Application.Dtos.Notifications;

// A single notification for list responses.
public record NotificationDto(
    Guid Id,
    string Type,
    string Title,
    string Body,
    Guid? TerritoryId,
    bool IsRead,
    DateTime CreatedAt);
