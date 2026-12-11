# Jellyfin Theme Control Plugin (`Jellyfin.Plugin.ThemeControl`)

適用於 **Jellyfin 12.4**（`.NET 10`）的主題曲播放與懸浮小控制元件外掛。

## 功能特色

- **瀏覽項目自動播放主題曲**：進入具備 `theme.mp3` 或 `theme-music/`（Jellyfin `ExtraType.ThemeSong`）的電影、影集、季或單集詳情頁時自動淡入播放。
- **同系列無縫續播**：支援 `inheritFromParent`，在同一個影集、季、單集之間切換時持續無縫播放，不重新開頭；離開至首頁或其他無主題曲項目時平滑淡出停止。
- **精簡懸浮小控制元件**：
  - 玻璃擬態浮動膠囊：顯示作品封面縮圖、曲名、作品名稱與多首計數標章。
  - 完整互動控制：播放／暫停、可拖曳進度條、音量滑桿＋靜音、多首主題曲上下首、循環模式（清單循環／單曲循環／關閉）、個人自動播放開關、收合為迷你圓鈕（附播放音波動畫）與關閉按鈕。
  - 瀏覽器 `localStorage` 自動記住個人音量、靜音、自動播放、循環模式與收合狀態。
- **獨立接管、避免重音**：所有使用者免開啟 Jellyfin 原生「主題曲」設定即可使用，並於前端自動抑制原生 `/Items/{id}/ThemeSongs` 與 `/Items/{id}/ThemeMedia` 的音訊結果（不修改帳號偏好、保留主題影片）。
- **播放正片自動讓音**：偵測到影片播放、全螢幕或一般音樂播放時立即停止主題曲。
- **跨外掛整合**：專屬 `/ThemeControl/Items/{id}/Themes` 與 `/ThemeControl/Stream/{themeItemId}` 端點嚴格驗證 `ExtraType.ThemeSong` 與擁有者可見權限，支援一般帳號、**Guest Visit** 訪客與已更新白名單之 **SharePlay** 檢視者。

## 建置與打包

```powershell
# 編譯與執行後端單元測試
dotnet build Jellyfin.Plugin.ThemeControl.sln -c Release
dotnet test Jellyfin.Plugin.ThemeControl.sln -c Release

# 執行前端 DOM 測試
node --test tests\Jellyfin.Plugin.ThemeControl.Tests\theme-control.dom.test.mjs

# 封裝發佈 ZIP 並更新 manifest.json
powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1
```

## Jellyfin 外掛倉庫安裝連結

在 Jellyfin 控制台 → **外掛 (Plugins)** → **存放庫 (Repositories)** → 新增存放庫：

- **存放庫名稱**：`Theme Control`
- **存放庫網址**：

```text
https://raw.githubusercontent.com/lingyu-ily/jellyfin_themecontrol/main/manifest.json
```

新增後至「目錄 (Catalog)」找到 **Theme Control** 安裝並重啟 Jellyfin 即可。

## 手動安裝方式

1. 將 `dist\ThemeControl\`（含 `Jellyfin.Plugin.ThemeControl.dll` 與 `meta.json`）複製到 Jellyfin 伺服器的 `plugins\Theme Control\` 目錄。
2. 重新啟動 Jellyfin 伺服器。
3. 至「控制台 → 外掛 → Theme Control」依需求調整預設音量、淡入淡出時間、停靠位置等選項。
