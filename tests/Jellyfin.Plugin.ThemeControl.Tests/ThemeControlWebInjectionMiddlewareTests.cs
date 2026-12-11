using System.Text;
using Jellyfin.Plugin.ThemeControl.Configuration;
using Jellyfin.Plugin.ThemeControl.Middleware;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Configuration;
using Microsoft.AspNetCore.Http;
using Moq;
using Xunit;

namespace Jellyfin.Plugin.ThemeControl.Tests;

public sealed class ThemeControlWebInjectionMiddlewareTests
{
    [Fact]
    public async Task InvokeAsync_WebIndexHtmlWhenEnabled_InjectsBootstrapAndAssets()
    {
        var middleware = new ThemeControlWebInjectionMiddleware(async ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status200OK;
            ctx.Response.ContentType = "text/html; charset=utf-8";
            await ctx.Response.WriteAsync("<!doctype html><html><head><title>Jellyfin</title></head><body></body></html>");
        });

        var context = new DefaultHttpContext();
        context.Request.Method = "GET";
        context.Request.Path = "/web/index.html";
        using var responseStream = new MemoryStream();
        context.Response.Body = responseStream;

        await middleware.InvokeAsync(
            context,
            CreateConfigProvider(new PluginConfiguration { Enabled = true, DefaultVolumePercent = 40 }),
            CreateServerConfig("/media"),
            CreateAppHost("srv-999"));

        responseStream.Seek(0, SeekOrigin.Begin);
        var html = await new StreamReader(responseStream, Encoding.UTF8).ReadToEndAsync(TestContext.Current.CancellationToken);

        Assert.Contains("id=\"jellyfin-themecontrol-bootstrap\"", html, StringComparison.Ordinal);
        Assert.Contains("href=\"/media/ThemeControl/client.css?v=", html, StringComparison.Ordinal);
        Assert.Contains("src=\"/media/ThemeControl/client.js?v=", html, StringComparison.Ordinal);
        Assert.Contains("\"defaultVolumePercent\":40", html, StringComparison.Ordinal);
        Assert.Contains("\"serverId\":\"srv-999\"", html, StringComparison.Ordinal);
    }

    [Fact]
    public async Task InvokeAsync_WhenDisabled_DoesNotInject()
    {
        var middleware = new ThemeControlWebInjectionMiddleware(async ctx =>
        {
            ctx.Response.StatusCode = StatusCodes.Status200OK;
            ctx.Response.ContentType = "text/html";
            await ctx.Response.WriteAsync("<html><head></head><body></body></html>");
        });

        var context = new DefaultHttpContext();
        context.Request.Method = "GET";
        context.Request.Path = "/web/index.html";
        using var responseStream = new MemoryStream();
        context.Response.Body = responseStream;

        await middleware.InvokeAsync(
            context,
            CreateConfigProvider(new PluginConfiguration { Enabled = false }),
            CreateServerConfig(string.Empty),
            CreateAppHost("srv-1"));

        responseStream.Seek(0, SeekOrigin.Begin);
        var html = await new StreamReader(responseStream, Encoding.UTF8).ReadToEndAsync(TestContext.Current.CancellationToken);

        Assert.DoesNotContain("jellyfin-themecontrol-bootstrap", html, StringComparison.Ordinal);
    }

    [Fact]
    public void InjectAssets_Idempotent_DoesNotDoubleInject()
    {
        var config = new PluginConfiguration();
        var original = "<html><head><title>JF</title></head><body></body></html>";
        var once = ThemeControlWebInjectionMiddleware.InjectAssets(original, string.Empty, "srv-1", config);
        var twice = ThemeControlWebInjectionMiddleware.InjectAssets(once, string.Empty, "srv-1", config);

        Assert.Equal(once, twice);
    }

    private static IThemeControlConfigurationProvider CreateConfigProvider(PluginConfiguration config)
    {
        var mock = new Mock<IThemeControlConfigurationProvider>();
        mock.SetupGet(c => c.Current).Returns(config);
        return mock.Object;
    }

    private static IServerConfigurationManager CreateServerConfig(string baseUrl)
    {
        var mock = new Mock<IServerConfigurationManager>();
        mock.Setup(s => s.GetConfiguration("network")).Returns(new NetworkConfiguration { BaseUrl = baseUrl });
        return mock.Object;
    }

    private static IServerApplicationHost CreateAppHost(string systemId)
    {
        var mock = new Mock<IServerApplicationHost>();
        mock.SetupGet(h => h.SystemId).Returns(systemId);
        return mock.Object;
    }
}
