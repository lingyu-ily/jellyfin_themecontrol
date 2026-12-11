using System.Net.Mime;
using System.Reflection;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.ThemeControl.Configuration;
using Jellyfin.Plugin.ThemeControl.Services;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Configuration;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Net;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.ThemeControl.Api;

/// <summary>
/// Public asset, configuration, theme discovery, and range-enabled theme audio streaming endpoints.
/// </summary>
[ApiController]
[Route("ThemeControl")]
public sealed class ThemeControlController : ControllerBase
{
    private const string ClientJsResourceName = "Jellyfin.Plugin.ThemeControl.Web.theme-control.js";
    private const string ClientCssResourceName = "Jellyfin.Plugin.ThemeControl.Web.theme-control.css";

    private readonly IThemeControlConfigurationProvider _configProvider;
    private readonly IThemeMediaService _themeMediaService;
    private readonly IServerConfigurationManager _serverConfigurationManager;
    private readonly IServerApplicationHost _applicationHost;
    private readonly IAuthorizationContext _authorizationContext;
    private readonly IUserManager _userManager;

    /// <summary>
    /// Initializes a new instance of the <see cref="ThemeControlController"/> class.
    /// </summary>
    public ThemeControlController(
        IThemeControlConfigurationProvider configProvider,
        IThemeMediaService themeMediaService,
        IServerConfigurationManager serverConfigurationManager,
        IServerApplicationHost applicationHost,
        IAuthorizationContext authorizationContext,
        IUserManager userManager)
    {
        _configProvider = configProvider;
        _themeMediaService = themeMediaService;
        _serverConfigurationManager = serverConfigurationManager;
        _applicationHost = applicationHost;
        _authorizationContext = authorizationContext;
        _userManager = userManager;
    }

    /// <summary>
    /// Serves the embedded Theme Control frontend script.
    /// </summary>
    [HttpGet("client.js")]
    [AllowAnonymous]
    [Produces("application/javascript")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult GetClientScript()
    {
        return ServeEmbeddedResource(ClientJsResourceName, "application/javascript; charset=utf-8");
    }

    /// <summary>
    /// Serves the embedded Theme Control frontend stylesheet.
    /// </summary>
    [HttpGet("client.css")]
    [AllowAnonymous]
    [Produces("text/css")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult GetClientStylesheet()
    {
        return ServeEmbeddedResource(ClientCssResourceName, "text/css; charset=utf-8");
    }

    /// <summary>
    /// Returns the non-sensitive Theme Control UI configuration for Jellyfin Web.
    /// </summary>
    [HttpGet("Config")]
    [AllowAnonymous]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<ThemeControlClientConfigDto> GetConfig()
    {
        Response.Headers.CacheControl = "no-cache, no-store, must-revalidate";
        var config = _configProvider.Current;
        var baseUrl = NormalizeBaseUrlPrefix(_serverConfigurationManager.GetNetworkConfiguration().BaseUrl);

        return Ok(new ThemeControlClientConfigDto(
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
            BaseUrl: baseUrl,
            ServerId: _applicationHost.SystemId ?? string.Empty));
    }

    /// <summary>
    /// Resolves theme songs for the specified item (and optionally its owning parent item).
    /// </summary>
    [HttpGet("Items/{itemId:guid}/Themes")]
    [Authorize]
    [Produces(MediaTypeNames.Application.Json)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ItemThemesResponseDto>> GetItemThemes(
        [FromRoute] Guid itemId,
        [FromQuery] bool? inheritFromParent = null)
    {
        Response.Headers.CacheControl = "no-cache, no-store, must-revalidate";

        var config = _configProvider.Current;
        if (!config.Enabled)
        {
            return Ok(new ItemThemesResponseDto(
                ItemId: itemId.ToString("N"),
                OwnerId: itemId.ToString("N"),
                OwnerName: string.Empty,
                OwnerType: string.Empty,
                HasOwnerImage: false,
                OwnerImageTag: null,
                Tracks: []));
        }

        var user = await ResolveAuthenticatedUserAsync().ConfigureAwait(false);
        var effectiveInherit = inheritFromParent ?? config.InheritFromParent;
        var result = _themeMediaService.ResolveItemThemes(itemId, user, effectiveInherit);
        if (result is null)
        {
            return NotFound();
        }

        return Ok(result);
    }

    /// <summary>
    /// Streams a validated theme song audio file with HTTP byte-range support for scrubbing.
    /// </summary>
    [HttpGet("Stream/{themeItemId:guid}")]
    [HttpHead("Stream/{themeItemId:guid}")]
    [Authorize]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status206PartialContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult> StreamThemeSong([FromRoute] Guid themeItemId)
    {
        var config = _configProvider.Current;
        if (!config.Enabled)
        {
            return NotFound();
        }

        var user = await ResolveAuthenticatedUserAsync().ConfigureAwait(false);
        var streamFile = _themeMediaService.ResolveThemeStream(themeItemId, user);
        if (streamFile is null)
        {
            return NotFound();
        }

        Response.Headers.CacheControl = "private, max-age=3600";
        Response.GetTypedHeaders().LastModified = streamFile.LastModifiedUtc;
        return PhysicalFile(
            physicalPath: streamFile.FilePath,
            contentType: streamFile.ContentType,
            enableRangeProcessing: true);
    }

    private async Task<User?> ResolveAuthenticatedUserAsync()
    {
        if (HttpContext is null)
        {
            return null;
        }

        var authInfo = await _authorizationContext.GetAuthorizationInfo(HttpContext).ConfigureAwait(false);
        if (authInfo is null || !authInfo.IsAuthenticated || authInfo.IsApiKey || authInfo.UserId == Guid.Empty)
        {
            return null;
        }

        return _userManager.GetUserById(authInfo.UserId);
    }

    private ActionResult ServeEmbeddedResource(string resourceName, string contentType)
    {
        var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName);
        if (stream is null)
        {
            return NotFound();
        }

        Response.Headers.CacheControl = "public, max-age=300";
        return File(stream, contentType);
    }

    internal static string NormalizeBaseUrlPrefix(string? baseUrl)
    {
        if (string.IsNullOrWhiteSpace(baseUrl))
        {
            return string.Empty;
        }

        var trimmed = baseUrl.Trim().Trim('/');
        return string.IsNullOrEmpty(trimmed) ? string.Empty : "/" + trimmed;
    }
}
