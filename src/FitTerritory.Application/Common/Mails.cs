using System.Net;
using FitTerritory.Application.Services;

namespace FitTerritory.Application.Common;

// The two emails the app sends. Mail programs need the styles on each element.
public static class Mails
{
    private const string Text = "margin:0 0 14px;font-size:15px;line-height:1.5;color:#4b453d";

    public static MailMessage Code(string to, string code, int minutes) => new(to, $"{code} is your FitTerritory code",
        Page($"Your code is {code}", $"""
            <div style="padding:18px;border-radius:20px;background:#f4efe7;text-align:center">
            <p style="{Text}">Use this code to choose a new password.</p>
            <p style="margin:0 0 14px;font-size:42px;font-weight:800;color:#C43A00">{code[..3]}&nbsp;{code[3..]}</p>
            <p style="{Text};margin:0">It works for {minutes} minutes, and only once.</p></div>
            <p style="{Text};margin-top:18px">Didn't ask for this? Ignore this email. Your password stays the same.</p>
            """),
        $"Your FitTerritory code is {code}. Use it to choose a new password. It works for {minutes} minutes, and only once.\n\n" +
        "Didn't ask for this? Ignore this email. Your password stays the same.");

    public static MailMessage Error(string to, string where, IReadOnlyList<(string Label, string Value)> facts)
    {
        const string limits = "You get one email an hour for the same error, and at most 10 a day. No names, emails or locations are included.";
        var rows = string.Concat(facts.Select(f =>
            $"<p style=\"{Text}\"><b>{WebUtility.HtmlEncode(f.Label)}</b><br>{WebUtility.HtmlEncode(f.Value)}</p>"));
        return new(to, $"FitTerritory error: {where}",
            Page($"New error: {WebUtility.HtmlEncode(where)}",
                $"<div style=\"padding:18px 18px 4px;border-radius:20px;background:#f4efe7\">{rows}</div><p style=\"{Text};margin-top:18px\">{limits}</p>"),
            string.Join("\n", facts.Select(f => $"{f.Label}: {f.Value}")) + "\n\n" + limits);
    }

    private static string Page(string title, string body) => $"""
        <!doctype html><html><body style="margin:0;padding:24px;background:#ffffff;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#1c1a17">
        <div style="max-width:480px;margin:auto"><p style="margin:0 0 20px;font-size:17px;font-weight:800">Fit<span style="color:#C43A00">Territory</span></p>
        <h1 style="margin:0 0 16px;font-size:24px">{title}</h1>{body}</div></body></html>
        """;
}
