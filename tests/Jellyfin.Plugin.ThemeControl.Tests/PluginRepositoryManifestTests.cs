using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;
using MediaBrowser.Model.Updates;
using Xunit;

namespace Jellyfin.Plugin.ThemeControl.Tests;

public sealed class PluginRepositoryManifestTests
{
    private static string FindRepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            if (File.Exists(Path.Combine(dir.FullName, "Jellyfin.Plugin.ThemeControl.sln")))
            {
                return dir.FullName;
            }

            dir = dir.Parent;
        }

        throw new InvalidOperationException("Could not locate repository root containing Jellyfin.Plugin.ThemeControl.sln.");
    }

    [Fact]
    public async Task ManifestJson_DeserializesAsJellyfinPackageInfoAndMatchesReleaseZip()
    {
        var repoRoot = FindRepoRoot();
        var manifestPath = Path.Combine(repoRoot, "manifest.json");
        Assert.True(File.Exists(manifestPath), $"Expected manifest.json at {manifestPath}. Run scripts/build-release.ps1 first.");

        var json = await File.ReadAllTextAsync(manifestPath, TestContext.Current.CancellationToken);
        var packages = JsonSerializer.Deserialize<PackageInfo[]>(json);
        Assert.NotNull(packages);
        var package = Assert.Single(packages);

        Assert.Equal(Plugin.PluginId, package.Id);
        Assert.Equal("Theme Control", package.Name);
        Assert.Equal("lingyu-ily", package.Owner);
        Assert.NotEmpty(package.Versions);

        var latest = package.Versions[0];
        Assert.Equal("12.4.0.0", latest.TargetAbi);
        Assert.NotNull(latest.SourceUrl);
        Assert.StartsWith("https://raw.githubusercontent.com/lingyu-ily/jellyfin_themecontrol/main/releases/", latest.SourceUrl, StringComparison.Ordinal);
        Assert.EndsWith(".zip", latest.SourceUrl, StringComparison.OrdinalIgnoreCase);

        var zipFileName = Path.GetFileName(new Uri(latest.SourceUrl).AbsolutePath);
        var zipPath = Path.Combine(repoRoot, "releases", zipFileName);
        Assert.True(File.Exists(zipPath), $"Expected release archive at {zipPath}");

        await using (var stream = File.OpenRead(zipPath))
        {
            var actualMd5 = Convert.ToHexString(await MD5.HashDataAsync(stream, TestContext.Current.CancellationToken));
            Assert.Equal(latest.Checksum, actualMd5, ignoreCase: true);
        }

        using var archive = ZipFile.OpenRead(zipPath);
        var entryNames = archive.Entries.Select(e => e.FullName).OrderBy(n => n, StringComparer.Ordinal).ToArray();
        Assert.Equal(new[] { "Jellyfin.Plugin.ThemeControl.dll", "meta.json" }, entryNames);
    }
}
