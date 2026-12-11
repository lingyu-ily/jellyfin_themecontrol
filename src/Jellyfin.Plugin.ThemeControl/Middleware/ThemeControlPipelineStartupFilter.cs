using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;

namespace Jellyfin.Plugin.ThemeControl.Middleware;

/// <summary>
/// Registers Theme Control HTML injection middleware in Jellyfin's ASP.NET Core pipeline.
/// </summary>
public sealed class ThemeControlPipelineStartupFilter : IStartupFilter
{
    /// <inheritdoc />
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next)
    {
        return app =>
        {
            app.UseMiddleware<ThemeControlWebInjectionMiddleware>();
            next(app);
        };
    }
}
