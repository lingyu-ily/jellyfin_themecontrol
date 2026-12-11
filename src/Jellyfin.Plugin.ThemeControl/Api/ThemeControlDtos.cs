namespace Jellyfin.Plugin.ThemeControl.Api;

/// <summary>
/// Public client configuration payload injected into Jellyfin Web or fetched from <c>/ThemeControl/Config</c>.
/// </summary>
public sealed record ThemeControlClientConfigDto(
    bool Enabled,
    bool AutoPlay,
    bool InheritFromParent,
    int DefaultVolumePercent,
    bool LoopByDefault,
    bool ShuffleMultipleThemes,
    int FadeDurationMs,
    string WidgetPosition,
    bool SuppressNativeThemeSongs,
    bool AllowAudioTranscodingFallback,
    string BaseUrl,
    string ServerId);

/// <summary>
/// Response describing resolved theme songs for a browsed item (or its owning ancestor).
/// </summary>
public sealed record ItemThemesResponseDto(
    string ItemId,
    string OwnerId,
    string OwnerName,
    string OwnerType,
    bool HasOwnerImage,
    string? OwnerImageTag,
    IReadOnlyList<ThemeTrackDto> Tracks);

/// <summary>
/// Metadata for a single theme audio track.
/// </summary>
public sealed record ThemeTrackDto(
    string Id,
    string Name,
    double? DurationSeconds,
    string Container,
    string MimeType,
    bool BrowserPlayable,
    int TrackIndex);
