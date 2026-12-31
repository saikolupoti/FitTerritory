namespace FitTerritory.Application.Dtos.Activities;

public record GpsPointDto(
    double Lat,
    double Lng,
    double Accuracy,
    double Speed,
    DateTime RecordedAt,
    bool IsMock = false);

// RawTrack: optional original readings, [unixMs, lat, lng, accuracy, speed or null] each.
public record UploadPointsRequest(List<GpsPointDto> Points, List<double?[]>? RawTrack = null);
