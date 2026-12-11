using System.Text;
using System.Text.Json;
using Jellyfin.Plugin.ThemeControl.Api;
using Jellyfin.Plugin.ThemeControl.Configuration;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Configuration;
using Microsoft.AspNetCore.Http;
using Microsoft.Net.Http.Headers;

namespace Jellyfin.Plugin.ThemeControl.Middleware;

/// <summary>
/// Injects Theme Control's bootstrap configuration, stylesheet, and client script into Jellyfin Web's
/// <c>index.html</c> response without modifying any files on disk.
/// </summary>
public sealed class ThemeControlWebInjectionMiddleware
{
    private const string ScriptMarker = "id=\"jellyfin-themecontrol-bootstrap\"";
    private static readonly string AssetVersion = typeof(ThemeControlWebInjectionMiddleware).Assembly.GetName().Version?.ToString() ?? "1.0.0.0";
    private static readonly JsonSerializerOptions CamelCaseJsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    private readonly RequestDelegate _next;

    /// <summary>
    /// Initializes a new instance of the <see cref="ThemeControlWebInjectionMiddleware"/> class.
    /// </summary>
    public ThemeControlWebInjectionMiddleware(RequestDelegate next)
    {
        _next = next;
    }

    /// <summary>
    /// Intercepts Jellyfin Web <c>index.html</c> responses and injects Theme Control bootstrap assets.
    /// </summary>
    public async Task InvokeAsync(
        HttpContext context,
        IThemeControlConfigurationProvider configProvider,
        IServerConfigurationManager serverConfigurationManager,
        IServerApplicationHost applicationHost)
    {
        var config = configProvider.Current;
        if (!config.Enabled)
        {
            await _next(context).ConfigureAwait(false);
            return;
        }

        var baseUrl = serverConfigurationManager.GetNetworkConfiguration().BaseUrl ?? string.Empty;
        if (!ThemeControlRequestClassifier.IsWebIndexRequest(context.Request.Method, context.Request.Path.Value, baseUrl))
        {
            await _next(context).ConfigureAwait(false);
            return;
        }

        // Prevent downstream compression or 304 Not Modified so we always receive plain HTML to inject into.
        context.Request.Headers.Remove(HeaderNames.AcceptEncoding);
        context.Request.Headers.Remove(HeaderNames.IfNoneMatch);
        context.Request.Headers.Remove(HeaderNames.IfModifiedSince);

        var originalBody = context.Response.Body;
        using var buffer = new MemoryStream();
        context.Response.Body = buffer;

        try
        {
            await _next(context).ConfigureAwait(false);

            buffer.Seek(0, SeekOrigin.Begin);

            if (context.Response.StatusCode == StatusCodes.Status200OK
                && IsHtmlResponse(context.Response.ContentType))
            {
                using var reader = new StreamReader(buffer, Encoding.UTF8, detectEncodingFromByteOrderMarks: true, leaveOpen: true);
                var html = await reader.ReadToEndAsync(context.RequestAborted).ConfigureAwait(false);

                var injectedHtml = InjectAssets(html, baseUrl, applicationHost.SystemId ?? string.Empty, config);
                var outputBytes = Encoding.UTF8.GetBytes(injectedHtml);

                context.Response.Headers.Remove(HeaderNames.ETag);
                context.Response.Headers.Remove(HeaderNames.ContentEncoding);
                context.Response.Headers[HeaderNames.CacheControl] = "no-cache, no-store, must-revalidate";
                context.Response.ContentLength = outputBytes.Length;

                context.Response.Body = originalBody;
                await originalBody.WriteAsync(outputBytes, context.RequestAborted).ConfigureAwait(false);
                return;
            }

            context.Response.Body = originalBody;
            await buffer.CopyToAsync(originalBody, context.RequestAborted).ConfigureAwait(false);
        }
        finally
        {
            context.Response.Body = originalBody;
        }
    }

    internal static string InjectAssets(
        string html,
        string baseUrl,
        string serverId,
        PluginConfiguration config)
    {
        if (string.IsNullOrEmpty(html) || html.Contains(ScriptMarker, StringComparison.OrdinalIgnoreCase))
        {
            return html;
        }

        var normalizedBaseUrl = ThemeControlController.NormalizeBaseUrlPrefix(baseUrl);
        var bootstrapPayload = new ThemeControlClientConfigDto(
            Enabled: config.Enabled,
            AutoPlay: config.AutoPlay,
            InheritFromParent: config.InheritFromParent,
            DefaultVolumePercent: config.GetNormalizedVolumePercent(),
            LoopByDefault: config.LoopByDefault,
            ShuffleMultipleThemes: config.ShuffleMultipleThemes,
            FadeDurationMs: config.GetNormalizedFadeDurationMs(),
            WidgetPosition: config.GetNormalizedWidgetPosition(),
            SuppressNativeThemeSongs: config.SuppressNativeThemeSongs,
            AllowAudioTranscodingFallback: config.AllowAudioTranscodingFallback,
            BaseUrl: normalizedBaseUrl,
            ServerId: serverId ?? string.Empty);

        var json = JsonSerializer.Serialize(bootstrapPayload, CamelCaseJsonOptions)
            .Replace("</", "<\\/", StringComparison.Ordinal);

        var snippet = $$"""
<link rel="stylesheet" href="{{normalizedBaseUrl}}/ThemeControl/client.css?v={{AssetVersion}}" />
<script {{ScriptMarker}}>
(function () {
  window.__JELLYFIN_THEMECONTROL_CONFIG__ = {{json}};
})();
</script>
<script src="{{normalizedBaseUrl}}/ThemeControl/client.js?v={{AssetVersion}}" defer></script>
""";

        var headCloseIndex = html.IndexOf("</head>", StringComparison.OrdinalIgnoreCase);
        if (headCloseIndex >= 0)
        {
            return html.Insert(headCloseIndex, snippet + "\n");
        }

        var bodyCloseIndex = html.IndexOf("</body>", StringComparison.OrdinalIgnoreCase);
        if (bodyCloseIndex >= 0)
        {
            return html.Insert(bodyCloseIndex, snippet + "\n");
        }

        return html + "\n" + snippet;
    }

    private static bool IsHtmlResponse(string? contentType)
    {
        return !string.IsNullOrWhiteSpace(contentType)
               && contentType.Contains("text/html", StringComparison.OrdinalIgnoreCase);
    }
}
