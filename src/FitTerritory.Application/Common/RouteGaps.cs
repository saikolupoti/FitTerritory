using FitTerritory.Domain.Entities;

namespace FitTerritory.Application.Common;

/// <summary>
/// Finds places where GPS was lost (or recording paused) while the person moved on.
/// Nobody knows the path taken there, so it is neither drawn, counted nor claimed.
/// The browser applies the same rule in gpsFilter.js.
/// </summary>
public static class RouteGaps
{
    // Indexes of the points that begin a new stretch after a gap.
    public static int[] Find(
        IReadOnlyList<ActivityPoint> points, ActivitySettings cfg,
        Func<ActivityPoint, ActivityPoint, double> distance)
    {
        var breaks = new List<int>();
        for (int i = 1; i < points.Count; i++)
            if ((points[i].RecordedAt - points[i - 1].RecordedAt).TotalSeconds > cfg.RouteGapSeconds &&
                distance(points[i - 1], points[i]) > cfg.RouteGapMeters)
                breaks.Add(i);
        return breaks.ToArray();
    }

    // The continuous stretches between those indexes, in order.
    public static List<List<ActivityPoint>> Split(
        IReadOnlyList<ActivityPoint> points, IReadOnlyList<int> breaks)
    {
        var parts = new List<List<ActivityPoint>>();
        int start = 0;
        foreach (int end in breaks.Append(points.Count))
        {
            if (end > start) parts.Add(points.Skip(start).Take(end - start).ToList());
            start = end;
        }
        return parts;
    }
}
