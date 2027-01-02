using System.Diagnostics;
using System.Text.RegularExpressions;
using FitTerritory.Application.Common;
using Microsoft.Extensions.Options;

namespace FitTerritory.Application.Services;

// Collects errors and turns them into a few emails for the owner. Kept in memory: a restart only
// forgets what was already sent. Everything is also in the server's log.
public partial class ErrorReporter
{
    private static readonly TimeSpan Gather = TimeSpan.FromMinutes(1); // count repeats before telling
    private static readonly TimeSpan Repeat = TimeSpan.FromHours(1);
    private const int MaxKinds = 200, MaxPerDay = 10;
    private const int MaxAppPerDay = 6; // anyone can send reports from the app, so they cannot use up the day

    private sealed class Kind
    {
        public required string Where, What, Line;
        public required bool FromApp;
        public int Count;
        public readonly HashSet<Guid> Players = [];
        public DateTime First;
        public DateTime? LastMail;
    }

    private readonly Dictionary<string, Kind> _kinds = [];
    private readonly EmailSettings _cfg;
    private DateOnly _day;
    private int _sent, _sentApp;

    public ErrorReporter(IOptions<EmailSettings> cfg) => _cfg = cfg.Value;

    public static string Version { get; } = Environment.GetEnvironmentVariable("RENDER_GIT_COMMIT") is { Length: >= 7 } commit ? commit[..7] : "unknown";
    private static readonly DateTime Started = Process.GetCurrentProcess().StartTime.ToUniversalTime();

    public void Report(string where, string what, string? line, Guid? userId, bool fromApp, DateTime now)
    {
        if (!_cfg.TellsOwner) return;
        (where, what, line) = (Clean(where, 80), Clean(what, 300), Clean(line ?? "", 200));
        lock (_kinds)
        {
            var key = $"{fromApp}|{where}|{what}";
            if (!_kinds.TryGetValue(key, out var kind))
            {
                if (_kinds.Count >= MaxKinds) return;
                _kinds[key] = kind = new Kind { Where = where, What = what, Line = line, FromApp = fromApp };
            }
            if (kind.Count == 0) kind.First = now;
            kind.Count++;
            if (userId is { } id && kind.Players.Count < 1000) kind.Players.Add(id);
        }
    }

    // Emails that are due now.
    public List<MailMessage> Take(DateTime now)
    {
        var mails = new List<MailMessage>();
        lock (_kinds)
        {
            var today = DateOnly.FromDateTime(now);
            if (today != _day) (_day, _sent, _sentApp) = (today, 0, 0);

            foreach (var (key, kind) in _kinds.ToList())
            {
                if (kind.Count == 0)
                {
                    if (kind.LastMail is null || now - kind.LastMail > Repeat) _kinds.Remove(key);
                    continue;
                }
                if (now - kind.First < Gather || now - kind.LastMail < Repeat) continue;
                if (_sent >= MaxPerDay || (kind.FromApp && _sentApp >= MaxAppPerDay)) continue;
                _sent++;
                if (kind.FromApp) _sentApp++;

                int minutes = Math.Max(1, (int)Math.Ceiling((now - kind.First).TotalMinutes));
                var facts = new List<(string, string)>
                {
                    ("What happened", kind.What),
                    ("Where", $"{kind.Where}, {(kind.FromApp ? "in the app" : "on the server")}"),
                    ("How often", $"{Many(kind.Count, "time")} in {Many(minutes, "minute")}" +
                        (kind.Players.Count > 0 ? $", {Many(kind.Players.Count, "player")}" : "")),
                    ("Version", $"{Version}, running since {Started:d MMMM HH:mm} UTC")
                };
                if (kind.Line.Length > 0) facts.Insert(2, ("Code", kind.Line));
                mails.Add(Mails.Error(_cfg.OwnerAddress, kind.Where, facts));
                kind.Count = 0;
                kind.Players.Clear();
                kind.LastMail = now;
            }
        }
        return mails;
    }

    private static string Many(int count, string word) => count == 1 ? $"1 {word}" : $"{count:N0} {word}s";

    // First line only, without anything that could identify a player or a place.
    public static string Clean(string text, int max)
    {
        text = text.Trim().Split('\n', 2)[0].Trim();
        if (text.Length > 2000) text = text[..2000];
        text = Address().Replace(text, "[email]");
        text = Id().Replace(text, "[id]");
        text = Decimals().Replace(text, "[number]");
        text = Query().Replace(text, "?...");
        return text.Length > max ? text[..max] + "..." : text;
    }

    [GeneratedRegex(@"[^\s@'""<>]+@[^\s@'""<>]+", RegexOptions.None, 200)] private static partial Regex Address();
    [GeneratedRegex(@"[0-9a-fA-F]{8}-[0-9a-fA-F-]{20,30}", RegexOptions.None, 200)] private static partial Regex Id();
    [GeneratedRegex(@"-?\d+\.\d{3,}", RegexOptions.None, 200)] private static partial Regex Decimals();
    [GeneratedRegex(@"\?\S+=\S*", RegexOptions.None, 200)] private static partial Regex Query();
}
