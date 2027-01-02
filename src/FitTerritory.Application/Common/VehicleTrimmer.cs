using FitTerritory.Domain.Entities;

namespace FitTerritory.Application.Common;

/// <summary>
/// Anti-cheat trim: separates walking/running from vehicle travel anywhere in a
/// route and keeps the longest continuous foot portion. Speed is judged over a
/// rolling window, so a single GPS spike or a short sprint is forgiven. A route gap
/// is never counted (see RouteGaps), so on its own it is not treated as a ride.
/// </summary>
public static class VehicleTrimmer
{
    public static List<ActivityPoint> KeepLongestFootPortion(
        List<ActivityPoint> points,
        ActivitySettings cfg,
        Func<ActivityPoint, ActivityPoint, double> distance,
        out double trimmedMeters)
    {
        trimmedMeters = 0;
        int n = points.Count;
        if (n < 2) return points;

        // Prefix distances keep this linear even for very dense uploads.
        var along = new double[n];
        for (int i = 1; i < n; i++)
            along[i] = along[i - 1] + distance(points[i - 1], points[i]);

        var rides = FindRides(points, along, cfg);
        if (rides.Count == 0) return points;

        int bestStart = 0, bestEnd = 0, cursor = 0;
        foreach (var (start, end) in rides)
        {
            Consider(cursor, start);
            cursor = end;
        }
        Consider(cursor, n - 1);

        trimmedMeters = along[n - 1] - (along[bestEnd] - along[bestStart]);
        return points.GetRange(bestStart, bestEnd - bestStart + 1);

        void Consider(int from, int to)
        {
            if (along[to] - along[from] > along[bestEnd] - along[bestStart])
                (bestStart, bestEnd) = (from, to);
        }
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
