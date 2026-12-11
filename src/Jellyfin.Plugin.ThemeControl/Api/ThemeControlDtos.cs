using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.ThemeControl.Api;

/// <summary>
/// Public client configuration payload injected into Jellyfin Web or fetched from <c>/ThemeControl/Config</c>.
/// </summary>
public sealed record ThemeControlClientConfigDto(
    [property: JsonPropertyName("enabled")] bool Enabled,
    [property: JsonPropertyName("autoPlay")] bool AutoPlay,
    [property: JsonPropertyName("inheritFromParent")] bool InheritFromParent,
    [property: JsonPropertyName("defaultVolumePercent")] int DefaultVolumePercent,
    [property: JsonPropertyName("loopByDefault")] bool LoopByDefault,
    [property: JsonPropertyName("shuffleMultipleThemes")] bool ShuffleMultipleThemes,
    [property: JsonPropertyName("fadeDurationMs")] int FadeDurationMs,
    [property: JsonPropertyName("widgetPosition")] string WidgetPosition,
    [property: JsonPropertyName("suppressNativeThemeSongs")] bool SuppressNativeThemeSongs,
    [property: JsonPropertyName("allowAudioTranscodingFallback")] bool AllowAudioTranscodingFallback,
    [property: JsonPropertyName("baseUrl")] string BaseUrl,
    [property: JsonPropertyName("serverId")] string ServerId);

/// <summary>
/// Response describing resolved theme songs for a browsed item (or its owning ancestor).
/// </summary>
public sealed record ItemThemesResponseDto(
    [property: JsonPropertyName("itemId")] string ItemId,
    [property: JsonPropertyName("ownerId")] string OwnerId,
    [property: JsonPropertyName("ownerName")] string OwnerName,
    [property: JsonPropertyName("ownerType")] string OwnerType,
    [property: JsonPropertyName("hasOwnerImage")] bool HasOwnerImage,
    [property: JsonPropertyName("ownerImageTag")] string? OwnerImageTag,
    [property: JsonPropertyName("tracks")] IReadOnlyList<ThemeTrackDto> Tracks);

/// <summary>
/// Metadata for a single theme audio track.
/// </summary>
public sealed record ThemeTrackDto(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("durationSeconds")] double? DurationSeconds,
    [property: JsonPropertyName("container")] string Container,
    [property: JsonPropertyName("mimeType")] string MimeType,
    [property: JsonPropertyName("browserPlayable")] bool BrowserPlayable,
    [property: JsonPropertyName("trackIndex")] int TrackIndex);
