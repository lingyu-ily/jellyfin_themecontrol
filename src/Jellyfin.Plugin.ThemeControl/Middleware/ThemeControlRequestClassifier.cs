using System.Text.RegularExpressions;

namespace Jellyfin.Plugin.ThemeControl.Middleware;

/// <summary>
/// Pure path and HTTP method classifier for Theme Control HTML injection.
/// </summary>
public static partial class ThemeControlRequestClassifier
{
    /// <summary>
    /// Normalizes a request path by stripping any configured Jellyfin BaseUrl prefix and collapsing slashes.
    /// </summary>
    public static string NormalizePath(string? rawPath, string? baseUrl)
    {
        if (string.IsNullOrWhiteSpace(rawPath))
        {
            return "/";
        }

        var path = MultiSlashRegex().Replace(rawPath.Trim(), "/");
        if (!path.StartsWith('/'))
        {
            path = "/" + path;
        }

        if (!string.IsNullOrWhiteSpace(baseUrl))
        {
            var normalizedBase = "/" + baseUrl.Trim().Trim('/');
            if (normalizedBase.Length > 1)
            {
                if (path.Equals(normalizedBase, StringComparison.OrdinalIgnoreCase))
                {
                    return "/";
                }

                if (path.StartsWith(normalizedBase + "/", StringComparison.OrdinalIgnoreCase))
                {
                    path = path[normalizedBase.Length..];
                }
            }
        }

        return path;
    }

    /// <summary>
    /// Determines whether the request targets Jellyfin Web's <c>index.html</c> entry document.
    /// </summary>
    public static bool IsWebIndexRequest(string? method, string? rawPath, string? baseUrl = null)
    {
        if (!string.Equals(method, "GET", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var path = NormalizePath(rawPath, baseUrl);
        return path.Equals("/web", StringComparison.OrdinalIgnoreCase)
               || path.Equals("/web/", StringComparison.OrdinalIgnoreCase)
               || path.Equals("/web/index.html", StringComparison.OrdinalIgnoreCase);
    }

    [GeneratedRegex("/{2,}", RegexOptions.CultureInvariant)]
    private static partial Regex MultiSlashRegex();
}
