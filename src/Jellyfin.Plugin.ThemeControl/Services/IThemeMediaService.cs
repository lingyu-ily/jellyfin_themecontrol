using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.ThemeControl.Api;
using MediaBrowser.Model.Entities;

namespace Jellyfin.Plugin.ThemeControl.Services;

/// <summary>
/// Lightweight snapshot of a Jellyfin library item used by <see cref="ThemeMediaService"/>.
/// </summary>
public sealed record ThemeItemSnapshot(
    Guid Id,
    string Name,
    string ItemType,
    ExtraType? ExtraType,
    string? Path,
    bool IsFileProtocol,
    long? RunTimeTicks,
    bool HasPrimaryImage,
    string? PrimaryImageTag,
    Guid? ParentId,
    Guid? OwnerId);

/// <summary>
/// Verified local audio file descriptor returned when streaming a theme song.
/// </summary>
public sealed record ThemeStreamFile(
    string FilePath,
    string ContentType,
    string FileName,
    DateTimeOffset LastModifiedUtc);

/// <summary>
/// Adapter isolating Jellyfin's <c>ILibraryManager</c>, <c>BaseItem</c> traversal, and file existence checks for testability.
/// </summary>
public interface IThemeLibraryAdapter
{
    /// <summary>
    /// Gets an item visible to the specified user (or unconditionally when <paramref name="user"/> is null).
    /// </summary>
    ThemeItemSnapshot? GetItemForUser(Guid itemId, User? user);

    /// <summary>
    /// Gets an item by identifier regardless of user visibility (used internally to verify ExtraType and owner).
    /// </summary>
    ThemeItemSnapshot? GetItemRaw(Guid itemId);

    /// <summary>
    /// Gets direct theme songs belonging to the specified item.
    /// </summary>
    IReadOnlyList<ThemeItemSnapshot> GetDirectThemeSongs(Guid itemId, User? user);

    /// <summary>
    /// Gets the parent item of the specified item, if any.
    /// </summary>
    ThemeItemSnapshot? GetParent(Guid itemId);

    /// <summary>
    /// Gets the owning item of an extra/theme item, if any.
    /// </summary>
    ThemeItemSnapshot? GetOwner(Guid itemId);

    /// <summary>
    /// Checks whether a local file exists and returns its last-write UTC timestamp when present.
    /// </summary>
    bool TryGetLocalFileInfo(string path, out DateTimeOffset lastModifiedUtc);
}

/// <summary>
/// Service responsible for resolving item theme songs and validating theme audio streams.
/// </summary>
public interface IThemeMediaService
{
    /// <summary>
    /// Resolves theme songs for the requested item, optionally inheriting from parent items.
    /// Returns <see langword="null"/> if the requested item does not exist or is not visible to the user.
    /// </summary>
    ItemThemesResponseDto? ResolveItemThemes(Guid itemId, User? user, bool inheritFromParent);

    /// <summary>
    /// Validates and resolves the local file descriptor for a theme song stream request.
    /// Returns <see langword="null"/> if the item is not a valid <see cref="ExtraType.ThemeSong"/>,
    /// the user cannot access its owner, or the backing file is unavailable.
    /// </summary>
    ThemeStreamFile? ResolveThemeStream(Guid themeItemId, User? user);
}
