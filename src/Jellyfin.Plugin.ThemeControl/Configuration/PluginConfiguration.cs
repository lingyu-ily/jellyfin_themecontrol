using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.ThemeControl.Configuration;

/// <summary>
/// Persisted configuration for the Jellyfin Theme Control plugin.
/// </summary>
public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>
    /// Gets or sets a value indicating whether the Theme Control player and floating widget are enabled.
    /// </summary>
    public bool Enabled { get; set; } = true;

    /// <summary>
    /// Gets or sets a value indicating whether theme music should automatically play when opening an item detail page.
    /// Users can override this locally in their browser via the floating widget.
    /// </summary>
    public bool AutoPlay { get; set; } = true;

    /// <summary>
    /// Gets or sets a value indicating whether items without direct theme songs inherit themes from parent items
    /// (for example, seasons and episodes inheriting their series theme song with seamless continuity).
    /// </summary>
    public bool InheritFromParent { get; set; } = true;

    /// <summary>
    /// Gets or sets the default playback volume percentage (0-100) for first-time visitors.
    /// </summary>
    public int DefaultVolumePercent { get; set; } = 35;

    /// <summary>
    /// Gets or sets a value indicating whether looping is enabled by default.
    /// </summary>
    public bool LoopByDefault { get; set; } = true;

    /// <summary>
    /// Gets or sets a value indicating whether multiple theme tracks for an item should start/play in shuffled order.
    /// </summary>
    public bool ShuffleMultipleThemes { get; set; }

    /// <summary>
    /// Gets or sets the audio fade-in and fade-out duration in milliseconds (0-3000).
    /// </summary>
    public int FadeDurationMs { get; set; } = 600;

    /// <summary>
    /// Gets or sets the default floating widget corner position (<c>bottom-right</c> or <c>bottom-left</c>).
    /// </summary>
    public string WidgetPosition { get; set; } = "bottom-right";

    /// <summary>
    /// Gets or sets a value indicating whether to suppress Jellyfin Web's native theme song playback
    /// so theme music never plays twice simultaneously.
    /// </summary>
    public bool SuppressNativeThemeSongs { get; set; } = true;

    /// <summary>
    /// Gets or sets a value indicating whether the frontend may fall back to Jellyfin's universal audio endpoint
    /// when a theme song uses a codec/container that browsers cannot play directly.
    /// </summary>
    public bool AllowAudioTranscodingFallback { get; set; } = true;

    /// <summary>
    /// Returns a clamped volume percentage in the range 0-100.
    /// </summary>
    public int GetNormalizedVolumePercent() => Math.Clamp(DefaultVolumePercent, 0, 100);

    /// <summary>
    /// Returns a clamped fade duration in milliseconds in the range 0-3000.
    /// </summary>
    public int GetNormalizedFadeDurationMs() => Math.Clamp(FadeDurationMs, 0, 3000);

    /// <summary>
    /// Returns a normalized widget position (<c>bottom-right</c> or <c>bottom-left</c>).
    /// </summary>
    public string GetNormalizedWidgetPosition()
    {
        return string.Equals(WidgetPosition?.Trim(), "bottom-left", StringComparison.OrdinalIgnoreCase)
            ? "bottom-left"
            : "bottom-right";
    }
}
