using Jellyfin.Plugin.ThemeControl.Configuration;
using Jellyfin.Plugin.ThemeControl.Middleware;
using Jellyfin.Plugin.ThemeControl.Services;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.ThemeControl;

/// <summary>
/// Registers Theme Control services and ASP.NET Core HTML injection middleware.
/// </summary>
public sealed class PluginServiceRegistrator : IPluginServiceRegistrator
{
    /// <inheritdoc />
    public void RegisterServices(IServiceCollection serviceCollection, IServerApplicationHost applicationHost)
    {
        serviceCollection.AddSingleton<IThemeControlConfigurationProvider, PluginConfigurationProvider>();
        serviceCollection.AddSingleton<IThemeLibraryAdapter, JellyfinThemeLibraryAdapter>();
        serviceCollection.AddSingleton<IThemeMediaService, ThemeMediaService>();
        serviceCollection.AddTransient<IStartupFilter, ThemeControlPipelineStartupFilter>();
    }
}
