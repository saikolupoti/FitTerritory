using FitTerritory.Domain.Enums;

namespace FitTerritory.Application.Dtos.Activities;

public record StartActivityRequest(ActivityType ActivityType = ActivityType.Walk, Guid? ClientActivityId = null);
