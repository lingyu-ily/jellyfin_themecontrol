namespace Jellyfin.Plugin.ThemeControl.Configuration;

/// <summary>
/// Abstraction for retrieving the live Theme Control plugin configuration.
/// </summary>
public interface IThemeControlConfigurationProvider
{
    /// <summary>
    /// Gets the current plugin configuration instance.
    /// </summary>
    PluginConfiguration Current { get; }
}

/// <summary>
/// Reads the active configuration from <see cref="Plugin.Instance"/>.
/// </summary>
public sealed class PluginConfigurationProvider : IThemeControlConfigurationProvider
{
    private static readonly PluginConfiguration DefaultConfiguration = new();

    /// <inheritdoc />
    public PluginConfiguration Current => Plugin.Instance?.Configuration ?? DefaultConfiguration;
}
