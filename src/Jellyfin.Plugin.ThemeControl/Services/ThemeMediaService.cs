using System.Globalization;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.ThemeControl.Api;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Entities;
using MediaBrowser.Model.Net;

namespace Jellyfin.Plugin.ThemeControl.Services;

/// <summary>
/// Default <see cref="IThemeLibraryAdapter"/> backed by Jellyfin's <see cref="ILibraryManager"/>.
/// </summary>
public sealed class JellyfinThemeLibraryAdapter : IThemeLibraryAdapter
{
    private readonly ILibraryManager _libraryManager;

    /// <summary>
    /// Initializes a new instance of the <see cref="JellyfinThemeLibraryAdapter"/> class.
    /// </summary>
    public JellyfinThemeLibraryAdapter(ILibraryManager libraryManager)
    {
        _libraryManager = libraryManager;
    }

    /// <inheritdoc />
    public ThemeItemSnapshot? GetItemForUser(Guid itemId, User? user)
    {
        if (itemId == Guid.Empty)
        {
            return null;
        }

        var item = user is null
            ? _libraryManager.GetItemById(itemId)
            : _libraryManager.GetItemById<BaseItem>(itemId, user);

        return item is null ? null : ToSnapshot(item);
    }

    /// <inheritdoc />
    public ThemeItemSnapshot? GetItemRaw(Guid itemId)
    {
        if (itemId == Guid.Empty)
        {
            return null;
        }

        var item = _libraryManager.GetItemById(itemId);
        return item is null ? null : ToSnapshot(item);
    }

    /// <inheritdoc />
    public IReadOnlyList<ThemeItemSnapshot> GetDirectThemeSongs(Guid itemId, User? user)
    {
        if (itemId == Guid.Empty)
        {
            return [];
        }

        var item = user is null
            ? _libraryManager.GetItemById(itemId)
            : _libraryManager.GetItemById<BaseItem>(itemId, user);

        if (item is null)
        {
            return [];
        }

        var themes = item.GetThemeSongs(user);
        if (themes.Count == 0)
        {
            return [];
        }

        var result = new List<ThemeItemSnapshot>(themes.Count);
        foreach (var theme in themes)
        {
            if (theme is not null)
            {
                result.Add(ToSnapshot(theme));
            }
        }

        return result;
    }

    /// <inheritdoc />
    public ThemeItemSnapshot? GetParent(Guid itemId)
    {
        var item = _libraryManager.GetItemById(itemId);
        var parent = item?.GetParent();
        return parent is null ? null : ToSnapshot(parent);
    }

    /// <inheritdoc />
    public ThemeItemSnapshot? GetOwner(Guid itemId)
    {
        var item = _libraryManager.GetItemById(itemId);
        if (item is null)
        {
            return null;
        }

        var owner = item.GetOwner();
        if (owner is not null)
        {
            return ToSnapshot(owner);
        }

        if (item.OwnerId != Guid.Empty)
        {
            var byOwnerId = _libraryManager.GetItemById(item.OwnerId);
            if (byOwnerId is not null)
            {
                return ToSnapshot(byOwnerId);
            }
        }

        return null;
    }

    /// <inheritdoc />
    public bool TryGetLocalFileInfo(string path, out DateTimeOffset lastModifiedUtc)
    {
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
        {
            lastModifiedUtc = default;
            return false;
        }

        var info = new FileInfo(path);
        lastModifiedUtc = new DateTimeOffset(info.LastWriteTimeUtc, TimeSpan.Zero);
        return true;
    }

    private static ThemeItemSnapshot ToSnapshot(BaseItem item)
    {
        var primaryImage = item.GetImageInfo(ImageType.Primary, 0);
        var hasPrimary = primaryImage is not null;
        var primaryTag = hasPrimary
            ? primaryImage!.DateModified.Ticks.ToString("x", CultureInfo.InvariantCulture)
            : null;

        return new ThemeItemSnapshot(
            Id: item.Id,
            Name: item.Name ?? string.Empty,
            ItemType: item.GetBaseItemKind().ToString(),
            ExtraType: item.ExtraType,
            Path: item.Path,
            IsFileProtocol: item.IsFileProtocol,
            RunTimeTicks: item.RunTimeTicks,
            HasPrimaryImage: hasPrimary,
            PrimaryImageTag: primaryTag,
            ParentId: item.ParentId == Guid.Empty ? null : item.ParentId,
            OwnerId: item.OwnerId == Guid.Empty ? null : item.OwnerId);
    }
}

/// <summary>
/// Resolves item theme songs with optional parent inheritance and strictly validates theme stream access.
/// </summary>
public sealed class ThemeMediaService : IThemeMediaService
{
    private const int MaxParentDepth = 8;

    private static readonly HashSet<string> BrowserPlayableExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".mp3",
        ".m4a",
        ".aac",
        ".ogg",
        ".oga",
        ".opus",
        ".wav",
        ".flac",
        ".webm"
    };

    private readonly IThemeLibraryAdapter _library;

    /// <summary>
    /// Initializes a new instance of the <see cref="ThemeMediaService"/> class.
    /// </summary>
    public ThemeMediaService(IThemeLibraryAdapter library)
    {
        _library = library;
    }

    /// <inheritdoc />
    public ItemThemesResponseDto? ResolveItemThemes(Guid itemId, User? user, bool inheritFromParent)
    {
        var requested = _library.GetItemForUser(itemId, user);
        if (requested is null)
        {
            return null;
        }

        var current = requested;
        IReadOnlyList<ThemeItemSnapshot> themes = [];
        var visited = new HashSet<Guid> { current.Id };

        for (var depth = 0; depth <= MaxParentDepth; depth++)
        {
            themes = _library.GetDirectThemeSongs(current.Id, user)
                .Where(IsPlayableThemeSong)
                .ToArray();

            if (themes.Count > 0 || !inheritFromParent)
            {
                break;
            }

            var parent = _library.GetParent(current.Id);
            if (parent is null || !visited.Add(parent.Id))
            {
                break;
            }

            // Stop climbing if the user cannot view the ancestor item (except folder containers when null).
            if (user is not null)
            {
                var visibleParent = _library.GetItemForUser(parent.Id, user);
                if (visibleParent is null)
                {
                    break;
                }

                parent = visibleParent;
            }

            current = parent;
        }

        var owner = themes.Count > 0 ? current : requested;
        var ordered = themes
            .OrderBy(t => GetDisplayName(t), StringComparer.OrdinalIgnoreCase)
            .ThenBy(t => t.Id)
            .ToArray();

        var trackDtos = new List<ThemeTrackDto>(ordered.Length);
        for (var i = 0; i < ordered.Length; i++)
        {
            var theme = ordered[i];
            var ext = GetNormalizedExtension(theme.Path);
            var container = string.IsNullOrEmpty(ext) ? string.Empty : ext.TrimStart('.').ToLowerInvariant();
            var mimeType = ResolveAudioMimeType(theme.Path, ext);
            var durationSeconds = theme.RunTimeTicks.HasValue && theme.RunTimeTicks.Value > 0
                ? Math.Round(theme.RunTimeTicks.Value / 10_000_000.0, 3)
                : (double?)null;

            trackDtos.Add(new ThemeTrackDto(
                Id: theme.Id.ToString("N"),
                Name: GetDisplayName(theme),
                DurationSeconds: durationSeconds,
                Container: container,
                MimeType: mimeType,
                BrowserPlayable: IsBrowserPlayableExtension(ext),
                TrackIndex: i));
        }

        return new ItemThemesResponseDto(
            ItemId: requested.Id.ToString("N"),
            OwnerId: owner.Id.ToString("N"),
            OwnerName: owner.Name,
            OwnerType: owner.ItemType,
            HasOwnerImage: owner.HasPrimaryImage,
            OwnerImageTag: owner.PrimaryImageTag,
            Tracks: trackDtos);
    }

    /// <inheritdoc />
    public ThemeStreamFile? ResolveThemeStream(Guid themeItemId, User? user)
    {
        if (themeItemId == Guid.Empty)
        {
            return null;
        }

        var theme = _library.GetItemRaw(themeItemId);
        if (theme is null || theme.ExtraType != ExtraType.ThemeSong)
        {
            return null;
        }

        if (!theme.IsFileProtocol || string.IsNullOrWhiteSpace(theme.Path))
        {
            return null;
        }

        // Enforce owner visibility when a user context is present.
        if (user is not null)
        {
            var owner = _library.GetOwner(theme.Id) ?? _library.GetParent(theme.Id);
            if (owner is not null)
            {
                var visibleOwner = _library.GetItemForUser(owner.Id, user);
                if (visibleOwner is null)
                {
                    return null;
                }
            }
            else if (_library.GetItemForUser(theme.Id, user) is null)
            {
                return null;
            }
        }

        if (!_library.TryGetLocalFileInfo(theme.Path, out var lastModifiedUtc))
        {
            return null;
        }

        var ext = GetNormalizedExtension(theme.Path);
        var contentType = ResolveAudioMimeType(theme.Path, ext);
        var fileName = Path.GetFileName(theme.Path);

        return new ThemeStreamFile(
            FilePath: theme.Path,
            ContentType: contentType,
            FileName: string.IsNullOrWhiteSpace(fileName) ? "theme.mp3" : fileName,
            LastModifiedUtc: lastModifiedUtc);
    }

    internal static bool IsBrowserPlayableExtension(string? extension)
    {
        return !string.IsNullOrWhiteSpace(extension) && BrowserPlayableExtensions.Contains(extension);
    }

    private bool IsPlayableThemeSong(ThemeItemSnapshot item)
    {
        return item.ExtraType == ExtraType.ThemeSong
               && item.IsFileProtocol
               && !string.IsNullOrWhiteSpace(item.Path);
    }

    private static string GetNormalizedExtension(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
        {
            return string.Empty;
        }

        return Path.GetExtension(path) ?? string.Empty;
    }

    private static string GetDisplayName(ThemeItemSnapshot item)
    {
        if (!string.IsNullOrWhiteSpace(item.Name))
        {
            return item.Name.Trim();
        }

        if (!string.IsNullOrWhiteSpace(item.Path))
        {
            var fileName = Path.GetFileNameWithoutExtension(item.Path);
            if (!string.IsNullOrWhiteSpace(fileName))
            {
                return fileName.Trim();
            }
        }

        return "Theme";
    }

    private static string ResolveAudioMimeType(string? path, string ext)
    {
        if (string.Equals(ext, ".m4a", StringComparison.OrdinalIgnoreCase))
        {
            return "audio/mp4";
        }

        if (string.Equals(ext, ".opus", StringComparison.OrdinalIgnoreCase))
        {
            return "audio/ogg";
        }

        if (!string.IsNullOrWhiteSpace(path))
        {
            var mime = MimeTypes.GetMimeType(path, "audio/mpeg");
            if (!string.IsNullOrWhiteSpace(mime)
                && !string.Equals(mime, "application/octet-stream", StringComparison.OrdinalIgnoreCase))
            {
                return mime;
            }
        }

        return "audio/mpeg";
    }
}
