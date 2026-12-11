using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.ThemeControl.Api;
using Jellyfin.Plugin.ThemeControl.Configuration;
using Jellyfin.Plugin.ThemeControl.Services;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Configuration;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Net;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Moq;
using Xunit;

namespace Jellyfin.Plugin.ThemeControl.Tests;

public sealed class ThemeControlControllerTests
{
    private static readonly Guid SampleItemId = Guid.Parse("11111111-2222-3333-4444-555566667777");
    private static readonly Guid SampleThemeId = Guid.Parse("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");

    [Fact]
    public void GetClientAssets_ReturnEmbeddedJsAndCss()
    {
        var controller = CreateController(new PluginConfiguration(), new Mock<IThemeMediaService>());

        var jsResult = Assert.IsType<FileStreamResult>(controller.GetClientScript());
        Assert.Equal("application/javascript; charset=utf-8", jsResult.ContentType);
        jsResult.FileStream.Dispose();

        var cssResult = Assert.IsType<FileStreamResult>(controller.GetClientStylesheet());
        Assert.Equal("text/css; charset=utf-8", cssResult.ContentType);
        cssResult.FileStream.Dispose();
    }

    [Fact]
    public void GetConfig_NormalizesConfigurationValuesAndBaseUrl()
    {
        var config = new PluginConfiguration
        {
            Enabled = true,
            AutoPlay = true,
            InheritFromParent = true,
            DefaultVolumePercent = 150,
            FadeDurationMs = -10,
            WidgetPosition = "bottom-left",
            SuppressNativeThemeSongs = true,
            AllowAudioTranscodingFallback = false
        };

        var controller = CreateController(config, new Mock<IThemeMediaService>(), baseUrl: "/jf/");
        var ok = Assert.IsType<OkObjectResult>(controller.GetConfig().Result);
        var dto = Assert.IsType<ThemeControlClientConfigDto>(ok.Value);

        Assert.True(dto.Enabled);
        Assert.Equal(100, dto.DefaultVolumePercent);
        Assert.Equal(0, dto.FadeDurationMs);
        Assert.Equal("bottom-left", dto.WidgetPosition);
        Assert.Equal("/jf", dto.BaseUrl);
        Assert.Equal("server-123", dto.ServerId);
        Assert.False(dto.AllowAudioTranscodingFallback);
    }

    [Fact]
    public async Task GetItemThemes_ResolvesForAuthenticatedUser()
    {
        var expected = new ItemThemesResponseDto(
            ItemId: SampleItemId.ToString("N"),
            OwnerId: SampleItemId.ToString("N"),
            OwnerName: "Dune",
            OwnerType: "Movie",
            HasOwnerImage: true,
            OwnerImageTag: "tag1",
            Tracks:
            [
                new ThemeTrackDto(SampleThemeId.ToString("N"), "Paul's Dream", 120, "mp3", "audio/mpeg", true, 0)
            ]);

        var user = new User("alice", "default", "default");
        var service = new Mock<IThemeMediaService>();
        service.Setup(s => s.ResolveItemThemes(SampleItemId, user, true)).Returns(expected);

        var controller = CreateController(new PluginConfiguration(), service, authenticatedUser: user);
        var result = await controller.GetItemThemes(SampleItemId);

        var ok = Assert.IsType<OkObjectResult>(result.Result);
        Assert.Equal(expected, ok.Value);
    }

    [Fact]
    public async Task GetItemThemes_WhenServiceReturnsNull_Returns404()
    {
        var service = new Mock<IThemeMediaService>();
        service.Setup(s => s.ResolveItemThemes(SampleItemId, It.IsAny<User?>(), true)).Returns((ItemThemesResponseDto?)null);

        var controller = CreateController(new PluginConfiguration(), service);
        var result = await controller.GetItemThemes(SampleItemId);

        Assert.IsType<NotFoundResult>(result.Result);
    }

    [Fact]
    public async Task StreamThemeSong_ValidThemeFile_ReturnsPhysicalFileWithRangeProcessing()
    {
        var modified = new DateTimeOffset(2026, 12, 10, 0, 0, 0, TimeSpan.Zero);
        var file = new ThemeStreamFile(@"C:\media\theme.mp3", "audio/mpeg", "theme.mp3", modified);

        var service = new Mock<IThemeMediaService>();
        service.Setup(s => s.ResolveThemeStream(SampleThemeId, It.IsAny<User?>())).Returns(file);

        var controller = CreateController(new PluginConfiguration(), service);
        var result = await controller.StreamThemeSong(SampleThemeId);

        var physical = Assert.IsType<PhysicalFileResult>(result);
        Assert.Equal(@"C:\media\theme.mp3", physical.FileName);
        Assert.Equal("audio/mpeg", physical.ContentType);
        Assert.True(physical.EnableRangeProcessing);
        Assert.Equal(modified, controller.Response.GetTypedHeaders().LastModified);
    }

    [Fact]
    public async Task StreamThemeSong_WhenDisabledOrInvalid_Returns404()
    {
        var service = new Mock<IThemeMediaService>();
        var controller = CreateController(new PluginConfiguration { Enabled = false }, service);

        var result = await controller.StreamThemeSong(SampleThemeId);
        Assert.IsType<NotFoundResult>(result);
        service.Verify(s => s.ResolveThemeStream(It.IsAny<Guid>(), It.IsAny<User?>()), Times.Never);
    }

    private static ThemeControlController CreateController(
        PluginConfiguration config,
        Mock<IThemeMediaService> themeService,
        string baseUrl = "",
        User? authenticatedUser = null)
    {
        var configProvider = new Mock<IThemeControlConfigurationProvider>();
        configProvider.SetupGet(c => c.Current).Returns(config);

        var serverConfig = new Mock<IServerConfigurationManager>();
        serverConfig.Setup(s => s.GetConfiguration("network")).Returns(new NetworkConfiguration { BaseUrl = baseUrl });

        var appHost = new Mock<IServerApplicationHost>();
        appHost.SetupGet(h => h.SystemId).Returns("server-123");

        var authContext = new Mock<IAuthorizationContext>();
        authContext.Setup(a => a.GetAuthorizationInfo(It.IsAny<HttpContext>())).ReturnsAsync(new AuthorizationInfo
        {
            IsAuthenticated = authenticatedUser is not null,
            User = authenticatedUser,
            Token = authenticatedUser is not null ? "valid-token" : string.Empty
        });

        var userManager = new Mock<IUserManager>();
        if (authenticatedUser is not null)
        {
            userManager.Setup(u => u.GetUserById(authenticatedUser.Id)).Returns(authenticatedUser);
        }

        var controller = new ThemeControlController(
            configProvider.Object,
            themeService.Object,
            serverConfig.Object,
            appHost.Object,
            authContext.Object,
            userManager.Object);

        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext()
        };

        return controller;
    }
}
