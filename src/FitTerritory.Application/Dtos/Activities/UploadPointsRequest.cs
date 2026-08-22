namespace FitTerritory.Application.Dtos.Activities;

public record GpsPointDto(
    double Lat,
    double Lng,
    double Accuracy,
    double Speed,
    DateTime RecordedAt,
    bool IsMock = false);

public record UploadPointsRequest(List<GpsPointDto> Points);
