using Jellyfin.Plugin.ThemeControl.Middleware;
using Xunit;

namespace Jellyfin.Plugin.ThemeControl.Tests;

public sealed class ThemeControlRequestClassifierTests
{
    [Theory]
    [InlineData("GET", "/web", null, true)]
    [InlineData("GET", "/web/", null, true)]
    [InlineData("GET", "/web/index.html", null, true)]
    [InlineData("GET", "/jellyfin/web/index.html", "/jellyfin", true)]
    [InlineData("GET", "/jellyfin/web/", "jellyfin/", true)]
    [InlineData("POST", "/web/index.html", null, false)]
    [InlineData("GET", "/web/main.js", null, false)]
    [InlineData("GET", "/ThemeControl/client.js", null, false)]
    public void IsWebIndexRequest_MatchesOnlyGetIndexHtml(string method, string path, string? baseUrl, bool expected)
    {
        Assert.Equal(expected, ThemeControlRequestClassifier.IsWebIndexRequest(method, path, baseUrl));
    }
}
