namespace FitTerritory.Application.Common;

// An expected failure whose message is safe to show to the user (HTTP 400).
// Anything else is a bug: it is logged and reported as a generic server error.
public class AppException : Exception
{
    public AppException(string message) : base(message) { }
}
