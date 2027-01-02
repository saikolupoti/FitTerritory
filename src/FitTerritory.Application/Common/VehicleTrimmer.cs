using FitTerritory.Domain.Entities;

namespace FitTerritory.Application.Common;

/// <summary>
/// Anti-cheat trim: separates walking/running from vehicle travel anywhere in a
/// route and keeps the walking and running, leaving a break where each ride was. Speed is judged over a
/// rolling window, so a single GPS spike or a short sprint is forgiven. A route gap
/// is never counted (see RouteGaps), so on its own it is not treated as a ride.
/// </summary>
public static class VehicleTrimmer
{
    public static (List<ActivityPoint> Points, int[] Breaks) KeepFoot(
        List<ActivityPoint> points, ActivitySettings cfg,
        Func<ActivityPoint, ActivityPoint, double> distance, out double trimmedMeters)
    {
        trimmedMeters = 0;
        int n = points.Count;
        if (n < 2) return (points, Array.Empty<int>());

        // Prefix distances keep this linear even for very dense uploads.
        var along = new double[n];
        for (int i = 1; i < n; i++)
            along[i] = along[i - 1] + distance(points[i - 1], points[i]);

        var rides = FindRides(points, along, cfg);
        if (rides.Count == 0) return (points, Array.Empty<int>());

        var parts = new List<(int Start, int End)>();
        int cursor = 0;
        foreach (var (start, end) in rides)
        {
            if (start >= cursor) parts.Add((cursor, start));
            cursor = end;
        }
        parts.Add((cursor, n - 1));

        double Meters((int Start, int End) p) => along[p.End] - along[p.Start];
        var longest = parts.MaxBy(Meters);
        var kept = new List<ActivityPoint>();
        var breaks = new List<int>();
        double keptMeters = 0;
        foreach (var part in parts)
        {
            double seconds = (points[part.End].RecordedAt - points[part.Start].RecordedAt).TotalSeconds;
            bool onFoot = Meters(part) >= cfg.MinFootMeters && seconds >= cfg.ExtraFootMinSeconds
                && Meters(part) / seconds <= cfg.ExtraFootMaxSpeedMps;
            if (part != longest && !onFoot) continue;
            if (kept.Count > 0) breaks.Add(kept.Count);
            kept.AddRange(points.GetRange(part.Start, part.End - part.Start + 1));
            keptMeters += Meters(part);
        }
        trimmedMeters = along[n - 1] - keptMeters;
        return (kept, breaks.ToArray());
    }

    private static List<(int Start, int End)> FindRides(
        List<ActivityPoint> points, double[] along, ActivitySettings cfg)
    {
        int n = points.Count;
        var fast = new List<(int Start, int End, bool OnlyGaps)>();
        int j = 0;
        for (int i = 1; i < n; i++)
        {
            while (j < i && Seconds(j, i) > cfg.SpeedWindowSeconds) j++;
            // A gap longer than the window is judged on its own.
            int start = j == i ? i - 1 : j;

            double seconds = Seconds(start, i);
            if (seconds < 5) continue; // too short to judge speed reliably
            if ((along[i] - along[start]) / seconds <= cfg.VehicleSpeedMps) continue;

            bool gap = start == i - 1 && seconds > cfg.RouteGapSeconds && along[i] - along[start] > cfg.RouteGapMeters;
            if (fast.Count > 0 && start <= fast[^1].End)
                fast[^1] = (fast[^1].Start, i, fast[^1].OnlyGaps && gap);
            else
                fast.Add((start, i, gap));
        }

        // Keep only sustained rides, or a shorter stretch that is far too fast for a sprint and after
        // which nobody walked (getting into a car, then stopping the recording).
        return fast.Where(f => !f.OnlyGaps).Select(f => Shrink(f.Start, f.End)).Where(f =>
        {
            double seconds = Seconds(f.Start, f.End);
            if (seconds > cfg.VehicleMinSeconds) return true;
            return seconds >= 20 && Speed(f.Start, f.End) > cfg.MaxSpeedMps
                && Speed(f.Start, n - 1) > cfg.VehicleSpeedMps * 0.6;
        }).ToList();

        // The window also caught slower walking at both ends. Only the fast part is a ride.
        (int Start, int End) Shrink(int from, int to)
        {
            while (from < to && Speed(from, from + 1) <= cfg.VehicleSpeedMps) from++;
            while (to > from && Speed(to - 1, to) <= cfg.VehicleSpeedMps) to--;
            return (from, to);
        }

        double Speed(int from, int to)
        {
            double seconds = Seconds(from, to);
            return seconds > 0 ? (along[to] - along[from]) / seconds : 0;
        }

        double Seconds(int from, int to) =>
            (points[to].RecordedAt - points[from].RecordedAt).TotalSeconds;
    }
}
