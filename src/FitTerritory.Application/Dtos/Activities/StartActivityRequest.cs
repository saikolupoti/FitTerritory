using FitTerritory.Domain.Enums;

namespace FitTerritory.Application.Dtos.Activities;

public record StartActivityRequest(ActivityType ActivityType, Guid? ClientActivityId = null);
