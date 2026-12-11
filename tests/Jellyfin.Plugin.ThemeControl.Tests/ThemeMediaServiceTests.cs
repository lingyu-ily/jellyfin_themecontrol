using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.ThemeControl.Services;
using MediaBrowser.Model.Entities;
using Moq;
using Xunit;

namespace Jellyfin.Plugin.ThemeControl.Tests;

public sealed class ThemeMediaServiceTests
{
    private static readonly Guid SeriesId = Guid.Parse("11111111-1111-1111-1111-111111111111");
    private static readonly Guid SeasonId = Guid.Parse("22222222-2222-2222-2222-222222222222");
    private static readonly Guid EpisodeId = Guid.Parse("33333333-3333-3333-3333-333333333333");
    private static readonly Guid ThemeId1 = Guid.Parse("44444444-4444-4444-4444-444444444441");
    private static readonly Guid ThemeId2 = Guid.Parse("44444444-4444-4444-4444-444444444442");
    private static readonly Guid RegularAudioId = Guid.Parse("55555555-5555-5555-5555-555555555555");

    [Fact]
    public void ResolveItemThemes_EpisodeInheritsSeriesThemes_ReturnsSeriesAsOwner()
    {
        var user = new User("viewer", "default", "default");
        var series = Snapshot(SeriesId, "Frieren", "Series", hasImage: true, imageTag: "abc123");
        var season = Snapshot(SeasonId, "Season 1", "Season", parentId: SeriesId);
        var episode = Snapshot(EpisodeId, "Episode 1", "Episode", parentId: SeasonId);
        var theme1 = ThemeSnapshot(ThemeId1, "Brave", @"C:\media\frieren\theme-music\01-brave.mp3", SeriesId, 95_0000000L);
        var theme2 = ThemeSnapshot(ThemeId2, "Anytime Anywhere", @"C:\media\frieren\theme-music\02-anytime.flac", SeriesId, 110_0000000L);

        var adapter = new Mock<IThemeLibraryAdapter>();
        adapter.Setup(a => a.GetItemForUser(EpisodeId, user)).Returns(episode);
        adapter.Setup(a => a.GetItemForUser(SeasonId, user)).Returns(season);
        adapter.Setup(a => a.GetItemForUser(SeriesId, user)).Returns(series);
        adapter.Setup(a => a.GetParent(EpisodeId)).Returns(season);
        adapter.Setup(a => a.GetParent(SeasonId)).Returns(series);
        adapter.Setup(a => a.GetDirectThemeSongs(EpisodeId, user)).Returns([]);
        adapter.Setup(a => a.GetDirectThemeSongs(SeasonId, user)).Returns([]);
        adapter.Setup(a => a.GetDirectThemeSongs(SeriesId, user)).Returns([theme1, theme2]);

        var service = new ThemeMediaService(adapter.Object);
        var result = service.ResolveItemThemes(EpisodeId, user, inheritFromParent: true);

        Assert.NotNull(result);
        Assert.Equal(EpisodeId.ToString("N"), result.ItemId);
        Assert.Equal(SeriesId.ToString("N"), result.OwnerId);
        Assert.Equal("Frieren", result.OwnerName);
        Assert.True(result.HasOwnerImage);
        Assert.Equal("abc123", result.OwnerImageTag);
        Assert.Equal(2, result.Tracks.Count);
        Assert.Equal("Anytime Anywhere", result.Tracks[0].Name);
        Assert.Equal("flac", result.Tracks[0].Container);
        Assert.True(result.Tracks[0].BrowserPlayable);
        Assert.Equal("Brave", result.Tracks[1].Name);
        Assert.Equal(95.0, result.Tracks[1].DurationSeconds);
    }

    [Fact]
    public void ResolveItemThemes_InheritDisabled_DoesNotClimbToParent()
    {
        var series = Snapshot(SeriesId, "Frieren", "Series");
        var episode = Snapshot(EpisodeId, "Episode 1", "Episode", parentId: SeriesId);
        var theme1 = ThemeSnapshot(ThemeId1, "Brave", @"C:\media\frieren\theme.mp3", SeriesId, 95_0000000L);

        var adapter = new Mock<IThemeLibraryAdapter>();
        adapter.Setup(a => a.GetItemForUser(EpisodeId, null)).Returns(episode);
        adapter.Setup(a => a.GetParent(EpisodeId)).Returns(series);
        adapter.Setup(a => a.GetDirectThemeSongs(EpisodeId, null)).Returns([]);
        adapter.Setup(a => a.GetDirectThemeSongs(SeriesId, null)).Returns([theme1]);

        var service = new ThemeMediaService(adapter.Object);
        var result = service.ResolveItemThemes(EpisodeId, null, inheritFromParent: false);

        Assert.NotNull(result);
        Assert.Empty(result.Tracks);
        Assert.Equal(EpisodeId.ToString("N"), result.OwnerId);
    }

    [Fact]
    public void ResolveItemThemes_ItemNotVisibleOrMissing_ReturnsNull()
    {
        var adapter = new Mock<IThemeLibraryAdapter>();
        adapter.Setup(a => a.GetItemForUser(EpisodeId, null)).Returns((ThemeItemSnapshot?)null);

        var service = new ThemeMediaService(adapter.Object);
        Assert.Null(service.ResolveItemThemes(EpisodeId, null, inheritFromParent: true));
    }

    [Fact]
    public void ResolveItemThemes_ExoticFormatMarksBrowserPlayableFalse()
    {
        var series = Snapshot(SeriesId, "Retro Show", "Series");
        var wmaTheme = ThemeSnapshot(ThemeId1, string.Empty, @"C:\media\retro\theme.wma", SeriesId, null);

        var adapter = new Mock<IThemeLibraryAdapter>();
        adapter.Setup(a => a.GetItemForUser(SeriesId, null)).Returns(series);
        adapter.Setup(a => a.GetDirectThemeSongs(SeriesId, null)).Returns([wmaTheme]);

        var service = new ThemeMediaService(adapter.Object);
        var result = service.ResolveItemThemes(SeriesId, null, inheritFromParent: true);

        Assert.NotNull(result);
        var track = Assert.Single(result.Tracks);
        Assert.Equal("theme", track.Name);
        Assert.Equal("wma", track.Container);
        Assert.False(track.BrowserPlayable);
    }

    [Fact]
    public void ResolveThemeStream_NonThemeSongItem_Rejected()
    {
        var regularAudio = new ThemeItemSnapshot(
            Id: RegularAudioId,
            Name: "Regular Song",
            ItemType: "Audio",
            ExtraType: null,
            Path: @"C:\music\song.mp3",
            IsFileProtocol: true,
            RunTimeTicks: 180_0000000L,
            HasPrimaryImage: false,
            PrimaryImageTag: null,
            ParentId: null,
            OwnerId: null);

        var adapter = new Mock<IThemeLibraryAdapter>();
        adapter.Setup(a => a.GetItemRaw(RegularAudioId)).Returns(regularAudio);

        var service = new ThemeMediaService(adapter.Object);
        Assert.Null(service.ResolveThemeStream(RegularAudioId, null));
    }

    [Fact]
    public void ResolveThemeStream_UserCannotViewOwner_Rejected()
    {
        var user = new User("restricted", "default", "default");
        var series = Snapshot(SeriesId, "Restricted Series", "Series");
        var theme = ThemeSnapshot(ThemeId1, "Theme", @"C:\media\restricted\theme.mp3", SeriesId, null);

        var adapter = new Mock<IThemeLibraryAdapter>();
        adapter.Setup(a => a.GetItemRaw(ThemeId1)).Returns(theme);
        adapter.Setup(a => a.GetOwner(ThemeId1)).Returns(series);
        adapter.Setup(a => a.GetItemForUser(SeriesId, user)).Returns((ThemeItemSnapshot?)null);

        var service = new ThemeMediaService(adapter.Object);
        Assert.Null(service.ResolveThemeStream(ThemeId1, user));
    }

    [Fact]
    public void ResolveThemeStream_ValidThemeSongAndVisibleOwner_ReturnsStreamFile()
    {
        var user = new User("viewer", "default", "default");
        var series = Snapshot(SeriesId, "Frieren", "Series");
        var theme = ThemeSnapshot(ThemeId1, "Theme", @"C:\media\frieren\theme.m4a", SeriesId, null);
        var modified = new DateTimeOffset(2026, 12, 1, 0, 0, 0, TimeSpan.Zero);

        var adapter = new Mock<IThemeLibraryAdapter>();
        adapter.Setup(a => a.GetItemRaw(ThemeId1)).Returns(theme);
        adapter.Setup(a => a.GetOwner(ThemeId1)).Returns(series);
        adapter.Setup(a => a.GetItemForUser(SeriesId, user)).Returns(series);
        adapter.Setup(a => a.TryGetLocalFileInfo(theme.Path!, out modified)).Returns(true);

        var service = new ThemeMediaService(adapter.Object);
        var stream = service.ResolveThemeStream(ThemeId1, user);

        Assert.NotNull(stream);
        Assert.Equal(@"C:\media\frieren\theme.m4a", stream.FilePath);
        Assert.Equal("audio/mp4", stream.ContentType);
        Assert.Equal("theme.m4a", stream.FileName);
        Assert.Equal(modified, stream.LastModifiedUtc);
    }

    private static ThemeItemSnapshot Snapshot(
        Guid id,
        string name,
        string type,
        Guid? parentId = null,
        bool hasImage = false,
        string? imageTag = null)
    {
        return new ThemeItemSnapshot(
            Id: id,
            Name: name,
            ItemType: type,
            ExtraType: null,
            Path: null,
            IsFileProtocol: true,
            RunTimeTicks: null,
            HasPrimaryImage: hasImage,
            PrimaryImageTag: imageTag,
            ParentId: parentId,
            OwnerId: null);
    }

    private static ThemeItemSnapshot ThemeSnapshot(
        Guid id,
        string name,
        string path,
        Guid ownerId,
        long? runtimeTicks)
    {
        return new ThemeItemSnapshot(
            Id: id,
            Name: name,
            ItemType: "Audio",
            ExtraType: ExtraType.ThemeSong,
            Path: path,
            IsFileProtocol: true,
            RunTimeTicks: runtimeTicks,
            HasPrimaryImage: false,
            PrimaryImageTag: null,
            ParentId: ownerId,
            OwnerId: ownerId);
    }
}
