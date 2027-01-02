using System.Net;
using System.Net.Http.Json;
using System.Threading.Channels;
using FitTerritory.Application.Common;
using Microsoft.Extensions.Options;

namespace FitTerritory.Application.Services;

public record MailMessage(string To, string Subject, string Html, string Text);

// Emails waiting to be sent, so nobody waits for the mail service.
public class MailQueue
{
    private readonly Channel<MailMessage> _channel = Channel.CreateBounded<MailMessage>(
        new BoundedChannelOptions(500) { FullMode = BoundedChannelFullMode.DropOldest });

    public void Add(MailMessage message) => _channel.Writer.TryWrite(message);
    public ChannelReader<MailMessage> Reader => _channel.Reader;
}

public class MailClient
{
    private readonly HttpClient _http;
    private readonly EmailSettings _cfg;

    public MailClient(HttpClient http, IOptions<EmailSettings> cfg)
    {
        _http = http;
        _cfg = cfg.Value;
    }

    public async Task SendAsync(MailMessage mail, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.brevo.com/v3/smtp/email");
        request.Headers.Add("api-key", _cfg.ApiKey);
        request.Content = JsonContent.Create(new
        {
            sender = new { name = "FitTerritory", email = _cfg.From },
            to = new[] { new { email = mail.To } },
            subject = mail.Subject,
            htmlContent = mail.Html,
            textContent = mail.Text
        });
        using var response = await _http.SendAsync(request, ct);
        // The answer can repeat the address, so only the number is reported.
        if (!response.IsSuccessStatusCode)
            throw new HttpRequestException($"The mail service answered {(int)response.StatusCode}.", null, response.StatusCode);
    }

    public static bool WorthRetrying(Exception ex) => ex is not HttpRequestException { StatusCode: { } status } ||
        (int)status >= 500 || status == HttpStatusCode.TooManyRequests;
}
