using FitTerritory.Domain.Entities;

namespace FitTerritory.Application.Common;

// Recognises faked locations. It is careful: an honest walk must never fail it, so a patient cheat can
// still pass. Rides are handled by VehicleTrimmer.
public static class FairPlay
{
    // Apps that fake a location move it in perfectly straight lines at one exact speed and always
    // report the same accuracy. A real phone wanders by far more than these few centimetres.
    // Readings are [time in ms, latitude, longitude, accuracy, ...].
    public static bool LooksGenerated(IReadOnlyList<double?[]> readings)
    {
        const double tiny = 0.05;
        const int minSteps = 60;
        const double minMeters = 200;

        int steps = 0, exact = 0;
        double meters = 0;
        double? accuracy = null;
        (double X, double Y, double Seconds)? last = null;
        for (int i = 1; i < readings.Count; i++)
        {
            var (a, b) = (readings[i - 1], readings[i]);
            if (a is not [{ } t0, { } lat0, { } lng0, { } acc0, ..] || b is not [{ } t1, { } lat1, { } lng1, { } acc1, ..]) return false;
            accuracy ??= acc0;
            if (acc1 != accuracy) return false;

            double seconds = (t1 - t0) / 1000;
            double x = (lng1 - lng0) * 111_195 * Math.Cos(lat0 * Math.PI / 180), y = (lat1 - lat0) * 111_195;
            double length = Math.Sqrt(x * x + y * y);
            if (seconds <= 0 || seconds > 15 || length < 0.3) { last = null; continue; } // standing, or a gap
            meters += length;
            if (last is { } p)
            {
                steps++;
                double before = Math.Sqrt(p.X * p.X + p.Y * p.Y);
                double sideways = Math.Abs(p.X * y - p.Y * x) / before;
                if (sideways < tiny && Math.Abs(length / seconds - before / p.Seconds) < tiny) exact++;
            }
            last = (x, y, seconds);
        }
        return steps >= minSteps && meters >= minMeters && exact >= steps * 0.9;
    }
}
