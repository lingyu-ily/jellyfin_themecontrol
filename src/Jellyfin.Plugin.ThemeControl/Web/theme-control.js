(function () {
    'use strict';

    var cfg = window.__JELLYFIN_THEMECONTROL_CONFIG__;
    if (!cfg || !cfg.enabled) {
        return;
    }

    if (window.__JELLYFIN_THEMECONTROL_INITIALIZED__) {
        return;
    }
    window.__JELLYFIN_THEMECONTROL_INITIALIZED__ = true;

    var PREFS_KEY = 'jf_themecontrol_prefs_v1';
    var WIDGET_ID = 'jf-theme-control-widget';
    var AUDIO_ID = 'jf-theme-control-audio';
    var CACHE_TTL_MS = 60000;
    var ROUTE_POLL_MS = 900;

    var nativeFetch = window.fetch ? window.fetch.bind(window) : null;
    var themeCache = {};
    var routeSeq = 0;
    var fadeRafId = null;
    var fadeTimerId = null;
    var isSeeking = false;
    var pollIntervalId = null;
    var lastObservedRouteKey = null;
    var destroyed = false;

    var SVG_ICONS = {
        note: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>',
        play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.14v14l11-7-11-7z"/></svg>',
        pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z"/></svg>',
        prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h2v12H6V6zm3.5 6 8.5 6V6l-8.5 6z"/></svg>',
        next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 6h2v12h-2V6zM6 18l8.5-6L6 6v12z"/></svg>',
        loop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/></svg>',
        volHigh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>',
        volLow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9v6h4l5 5V4l-5 5H7zm11.5 3A4.5 4.5 0 0 0 16 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>',
        volMute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.796 8.796 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a8.99 8.99 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"/></svg>',
        autoplay: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/></svg>',
        collapse: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>',
        close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12 19 6.41z"/></svg>'
    };

    function clamp(val, min, max) {
        if (typeof val !== 'number' || isNaN(val)) {
            return min;
        }
        return Math.min(max, Math.max(min, val));
    }

    function normalizeId(value) {
        return (value || '').toLowerCase().replace(/-/g, '').trim();
    }

    function normalizeBaseUrl(value) {
        if (!value || typeof value !== 'string') {
            return '';
        }
        var trimmed = value.trim().replace(/^\/+|\/+$/g, '');
        return trimmed ? '/' + trimmed : '';
    }

    var baseUrl = normalizeBaseUrl(cfg.baseUrl);
    var defaultVolume = clamp((typeof cfg.defaultVolumePercent === 'number' ? cfg.defaultVolumePercent : 35) / 100, 0, 1);
    var fadeDurationMs = clamp(typeof cfg.fadeDurationMs === 'number' ? cfg.fadeDurationMs : 600, 0, 3000);
    var widgetPosition = cfg.widgetPosition === 'bottom-left' ? 'bottom-left' : 'bottom-right';

    function loadPrefs() {
        var defaults = {
            volume: defaultVolume,
            muted: false,
            autoPlay: cfg.autoPlay !== false,
            loopMode: cfg.loopByDefault !== false ? 'all' : 'off',
            collapsed: false
        };
        try {
            var raw = window.localStorage.getItem(PREFS_KEY);
            if (!raw) {
                return defaults;
            }
            var parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') {
                return defaults;
            }
            return {
                volume: typeof parsed.volume === 'number' ? clamp(parsed.volume, 0, 1) : defaults.volume,
                muted: typeof parsed.muted === 'boolean' ? parsed.muted : defaults.muted,
                autoPlay: typeof parsed.autoPlay === 'boolean' ? parsed.autoPlay : defaults.autoPlay,
                loopMode: parsed.loopMode === 'all' || parsed.loopMode === 'one' || parsed.loopMode === 'off'
                    ? parsed.loopMode
                    : defaults.loopMode,
                collapsed: typeof parsed.collapsed === 'boolean' ? parsed.collapsed : defaults.collapsed
            };
        } catch (_) {
            return defaults;
        }
    }

    function savePrefs() {
        try {
            window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
        } catch (_) {
            // Ignore storage quota or private-mode errors
        }
    }

    var prefs = loadPrefs();

    var state = {
        visible: false,
        playing: false,
        fadingOut: false,
        autoplayBlocked: false,
        currentItemId: null,
        currentOwnerId: null,
        ownerName: '',
        ownerImageUrl: '',
        tracks: [],
        trackIndex: 0,
        usedFallbackStream: false,
        dismissedOwnerId: null,
        token: null
    };

    var ui = {
        root: null,
        audio: null,
        artImg: null,
        artFallback: null,
        orbBg: null,
        trackTitle: null,
        ownerName: null,
        trackBadge: null,
        statusHint: null,
        seek: null,
        timeCurrent: null,
        timeTotal: null,
        btnAutoPlay: null,
        btnCollapse: null,
        btnClose: null,
        btnPrev: null,
        btnPlay: null,
        btnNext: null,
        btnLoop: null,
        loopOneBadge: null,
        btnMute: null,
        volumeRange: null,
        orb: null
    };

    function readCredentials() {
        try {
            var raw = window.localStorage.getItem('jellyfin_credentials');
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    function getAuthToken() {
        if (window.ApiClient && typeof window.ApiClient.accessToken === 'function') {
            try {
                var apiToken = window.ApiClient.accessToken();
                if (apiToken) {
                    return String(apiToken);
                }
            } catch (_) {
                // Fall back to localStorage
            }
        }

        var creds = readCredentials();
        if (!creds || !Array.isArray(creds.Servers) || creds.Servers.length === 0) {
            return null;
        }

        var targetServerId = normalizeId(cfg.serverId);
        var currentOrigin = (window.location && window.location.origin ? window.location.origin : '').toLowerCase();
        var fallbackByOrigin = null;
        var fallbackFirst = null;

        for (var i = 0; i < creds.Servers.length; i++) {
            var server = creds.Servers[i];
            if (!server || !server.AccessToken) {
                continue;
            }
            if (!fallbackFirst) {
                fallbackFirst = server;
            }
            if (targetServerId && server.Id && normalizeId(server.Id) === targetServerId) {
                return String(server.AccessToken);
            }
            if (!fallbackByOrigin && currentOrigin) {
                var manual = (server.ManualAddress || '').toLowerCase();
                var local = (server.LocalAddress || '').toLowerCase();
                if ((manual && manual.indexOf(currentOrigin) === 0)
                    || (local && local.indexOf(currentOrigin) === 0)) {
                    fallbackByOrigin = server;
                }
            }
        }

        var chosen = fallbackByOrigin || fallbackFirst;
        return chosen && chosen.AccessToken ? String(chosen.AccessToken) : null;
    }

    function buildApiUrl(path) {
        return baseUrl + path;
    }

    function extractPathFromFetchInput(input) {
        var urlStr = '';
        if (typeof input === 'string') {
            urlStr = input;
        } else if (input && typeof input.url === 'string') {
            urlStr = input.url;
        } else if (input && typeof input.toString === 'function') {
            urlStr = String(input);
        }
        if (!urlStr) {
            return '';
        }
        try {
            var parsed = new URL(urlStr, window.location ? window.location.origin : 'http://localhost');
            return parsed.pathname || '';
        } catch (_) {
            var qIdx = urlStr.indexOf('?');
            return qIdx >= 0 ? urlStr.slice(0, qIdx) : urlStr;
        }
    }

    var THEME_SONGS_REGEX = /\/Items\/[^/]+\/ThemeSongs\/?$/i;
    var THEME_MEDIA_REGEX = /\/Items\/[^/]+\/ThemeMedia\/?$/i;

    function pickProp(obj, camelKey, pascalKey) {
        if (!obj || typeof obj !== 'object') {
            return undefined;
        }
        if (Object.prototype.hasOwnProperty.call(obj, camelKey) && obj[camelKey] !== undefined) {
            return obj[camelKey];
        }
        if (Object.prototype.hasOwnProperty.call(obj, pascalKey) && obj[pascalKey] !== undefined) {
            return obj[pascalKey];
        }
        return undefined;
    }

    function normalizeTrackDto(raw, fallbackIndex) {
        if (!raw || typeof raw !== 'object') {
            return null;
        }
        var id = pickProp(raw, 'id', 'Id');
        if (!id) {
            return null;
        }
        var name = pickProp(raw, 'name', 'Name');
        var durationSeconds = pickProp(raw, 'durationSeconds', 'DurationSeconds');
        var container = pickProp(raw, 'container', 'Container');
        var mimeType = pickProp(raw, 'mimeType', 'MimeType');
        var browserPlayable = pickProp(raw, 'browserPlayable', 'BrowserPlayable');
        var trackIndex = pickProp(raw, 'trackIndex', 'TrackIndex');
        return {
            id: String(id),
            name: name ? String(name) : '',
            durationSeconds: typeof durationSeconds === 'number' && isFinite(durationSeconds) ? durationSeconds : null,
            container: container ? String(container) : '',
            mimeType: mimeType ? String(mimeType) : '',
            browserPlayable: browserPlayable !== false,
            trackIndex: typeof trackIndex === 'number' && isFinite(trackIndex) ? trackIndex : fallbackIndex
        };
    }

    function normalizeThemeResponse(raw) {
        if (!raw || typeof raw !== 'object') {
            return null;
        }
        var rawTracks = pickProp(raw, 'tracks', 'Tracks');
        var tracks = [];
        if (Array.isArray(rawTracks)) {
            for (var i = 0; i < rawTracks.length; i++) {
                var normalizedTrack = normalizeTrackDto(rawTracks[i], i);
                if (normalizedTrack) {
                    tracks.push(normalizedTrack);
                }
            }
        }
        var itemId = pickProp(raw, 'itemId', 'ItemId');
        var ownerId = pickProp(raw, 'ownerId', 'OwnerId');
        var ownerName = pickProp(raw, 'ownerName', 'OwnerName');
        var ownerType = pickProp(raw, 'ownerType', 'OwnerType');
        var hasOwnerImage = pickProp(raw, 'hasOwnerImage', 'HasOwnerImage');
        var ownerImageTag = pickProp(raw, 'ownerImageTag', 'OwnerImageTag');
        return {
            itemId: itemId ? String(itemId) : '',
            ownerId: ownerId ? String(ownerId) : '',
            ownerName: ownerName ? String(ownerName) : '',
            ownerType: ownerType ? String(ownerType) : '',
            hasOwnerImage: !!hasOwnerImage,
            ownerImageTag: ownerImageTag ? String(ownerImageTag) : null,
            tracks: tracks
        };
    }

    function classifyNativeThemePath(pathname) {
        if (!pathname || pathname.toLowerCase().indexOf('/themecontrol/') !== -1) {
            return null;
        }
        if (THEME_SONGS_REGEX.test(pathname)) {
            return 'songs';
        }
        if (THEME_MEDIA_REGEX.test(pathname)) {
            return 'media';
        }
        return null;
    }

    function createEmptyThemeSongsObject(ownerId) {
        return {
            Items: [],
            TotalRecordCount: 0,
            StartIndex: 0,
            OwnerId: ownerId || '00000000000000000000000000000000'
        };
    }

    function stripThemeSongsFromMediaObject(data) {
        if (!data || typeof data !== 'object') {
            return data;
        }
        var copy = Object.assign({}, data);
        var existingOwnerId = data.ThemeSongsResult && data.ThemeSongsResult.OwnerId
            ? data.ThemeSongsResult.OwnerId
            : '00000000000000000000000000000000';
        copy.ThemeSongsResult = createEmptyThemeSongsObject(existingOwnerId);
        return copy;
    }

    function stripThemeSongsFromMediaText(text) {
        if (typeof text !== 'string' || !text) {
            return text;
        }
        try {
            var data = JSON.parse(text);
            if (data && typeof data === 'object') {
                return JSON.stringify(stripThemeSongsFromMediaObject(data));
            }
        } catch (_) {
            // Keep original response if non-JSON
        }
        return text;
    }

    function fireXhrEvent(xhr, type) {
        if (typeof xhr.dispatchEvent === 'function') {
            var evt;
            try {
                evt = typeof window.Event === 'function' ? new window.Event(type) : { type: type, target: xhr };
            } catch (_) {
                evt = { type: type, target: xhr };
            }
            xhr.dispatchEvent(evt);
            return;
        }
        var handler = xhr['on' + type];
        if (typeof handler === 'function') {
            handler.call(xhr, { type: type, target: xhr });
        }
    }

    function clearShortCircuitedXhrProps(xhr) {
        if (!xhr || !xhr._jfTcShortCircuited) {
            return;
        }
        xhr._jfTcShortCircuited = false;
        xhr._jfTcResponseOverridden = false;
        var props = ['readyState', 'status', 'statusText', 'responseURL', 'responseText', 'response', 'getAllResponseHeaders', 'getResponseHeader'];
        for (var i = 0; i < props.length; i++) {
            try {
                delete xhr[props[i]];
            } catch (_) {
                // Ignore non-configurable properties
            }
        }
    }

    function installNativeThemeSuppressor() {
        if (cfg.suppressNativeThemeSongs === false) {
            return;
        }

        if (nativeFetch) {
            window.fetch = function (input, init) {
                var mode = classifyNativeThemePath(extractPathFromFetchInput(input));
                if (mode === 'songs') {
                    var emptySongs = JSON.stringify(createEmptyThemeSongsObject());
                    if (typeof Response === 'function') {
                        return Promise.resolve(new Response(emptySongs, {
                            status: 200,
                            headers: { 'Content-Type': 'application/json; charset=utf-8' }
                        }));
                    }
                    return Promise.resolve({
                        ok: true,
                        status: 200,
                        json: function () { return Promise.resolve(JSON.parse(emptySongs)); },
                        text: function () { return Promise.resolve(emptySongs); }
                    });
                }

                if (mode === 'media') {
                    return nativeFetch(input, init).then(function (response) {
                        if (!response || !response.ok) {
                            return response;
                        }
                        var cloned = typeof response.clone === 'function' ? response.clone() : response;
                        return cloned.text().then(function (text) {
                            try {
                                var data = JSON.parse(text);
                                if (data && typeof data === 'object') {
                                    var modifiedObj = stripThemeSongsFromMediaObject(data);
                                    var modified = JSON.stringify(modifiedObj);
                                    if (typeof Response === 'function') {
                                        return new Response(modified, {
                                            status: response.status,
                                            statusText: response.statusText,
                                            headers: { 'Content-Type': 'application/json; charset=utf-8' }
                                        });
                                    }
                                    return {
                                        ok: true,
                                        status: response.status,
                                        json: function () { return Promise.resolve(modifiedObj); },
                                        text: function () { return Promise.resolve(modified); }
                                    };
                                }
                            } catch (_) {
                                // Keep original response if non-JSON
                            }
                            return response;
                        }).catch(function () {
                            return response;
                        });
                    });
                }

                return nativeFetch(input, init);
            };
        }

        var XHR = window.XMLHttpRequest;
        if (!XHR || !XHR.prototype || XHR.prototype.__jfTcPatched) {
            return;
        }

        var origOpen = XHR.prototype.open;
        var origSend = XHR.prototype.send;
        var origAbort = XHR.prototype.abort;
        if (typeof origOpen !== 'function' || typeof origSend !== 'function') {
            return;
        }

        var origResponseTextDesc = Object.getOwnPropertyDescriptor(XHR.prototype, 'responseText');
        var origResponseDesc = Object.getOwnPropertyDescriptor(XHR.prototype, 'response');

        function installXhrResponseOverride(xhr) {
            if (xhr._jfTcResponseOverridden) {
                return;
            }
            xhr._jfTcResponseOverridden = true;

            if (origResponseTextDesc && typeof origResponseTextDesc.get === 'function') {
                try {
                    Object.defineProperty(xhr, 'responseText', {
                        configurable: true,
                        get: function () {
                            var rawText = origResponseTextDesc.get.call(this);
                            if (!this._jfTcNativeThemeMode || this.readyState !== 4 || this.status < 200 || this.status >= 300) {
                                return rawText;
                            }
                            if (this._jfTcNativeThemeMode === 'songs') {
                                return JSON.stringify(createEmptyThemeSongsObject());
                            }
                            if (this._jfTcNativeThemeMode === 'media') {
                                if (this._jfTcRawText !== rawText) {
                                    this._jfTcRawText = rawText;
                                    this._jfTcStrippedText = stripThemeSongsFromMediaText(rawText);
                                }
                                return this._jfTcStrippedText;
                            }
                            return rawText;
                        }
                    });
                } catch (_) {
                    // Ignore if responseText cannot be overridden
                }
            }

            if (origResponseDesc && typeof origResponseDesc.get === 'function') {
                try {
                    Object.defineProperty(xhr, 'response', {
                        configurable: true,
                        get: function () {
                            var rawResp = origResponseDesc.get.call(this);
                            if (!this._jfTcNativeThemeMode || this.readyState !== 4 || this.status < 200 || this.status >= 300) {
                                return rawResp;
                            }
                            if (this.responseType === 'json') {
                                if (this._jfTcNativeThemeMode === 'songs') {
                                    return createEmptyThemeSongsObject();
                                }
                                if (this._jfTcNativeThemeMode === 'media' && rawResp && typeof rawResp === 'object') {
                                    if (this._jfTcRawObj !== rawResp) {
                                        this._jfTcRawObj = rawResp;
                                        this._jfTcStrippedObj = stripThemeSongsFromMediaObject(rawResp);
                                    }
                                    return this._jfTcStrippedObj;
                                }
                                return rawResp;
                            }
                            if (!this.responseType || this.responseType === 'text') {
                                if (typeof rawResp === 'string') {
                                    if (this._jfTcNativeThemeMode === 'songs') {
                                        return JSON.stringify(createEmptyThemeSongsObject());
                                    }
                                    if (this._jfTcNativeThemeMode === 'media') {
                                        if (this._jfTcRawText !== rawResp) {
                                            this._jfTcRawText = rawResp;
                                            this._jfTcStrippedText = stripThemeSongsFromMediaText(rawResp);
                                        }
                                        return this._jfTcStrippedText;
                                    }
                                }
                            }
                            return rawResp;
                        }
                    });
                } catch (_) {
                    // Ignore if response cannot be overridden
                }
            }
        }

        function tryShortCircuitThemeSongsXhr(xhr) {
            var emptyJson = JSON.stringify(createEmptyThemeSongsObject());
            var resolvedUrl = '';
            try {
                resolvedUrl = new URL(String(xhr._jfTcNativeThemeUrl || ''), window.location ? window.location.origin : 'http://localhost').href;
            } catch (_) {
                resolvedUrl = String(xhr._jfTcNativeThemeUrl || '');
            }

            try {
                Object.defineProperty(xhr, 'readyState', { configurable: true, get: function () { return 4; } });
                Object.defineProperty(xhr, 'status', { configurable: true, get: function () { return 200; } });
                Object.defineProperty(xhr, 'statusText', { configurable: true, get: function () { return 'OK'; } });
                Object.defineProperty(xhr, 'responseURL', { configurable: true, get: function () { return resolvedUrl; } });
                Object.defineProperty(xhr, 'responseText', { configurable: true, get: function () { return emptyJson; } });
                Object.defineProperty(xhr, 'response', {
                    configurable: true,
                    get: function () {
                        return this.responseType === 'json' ? createEmptyThemeSongsObject() : emptyJson;
                    }
                });
                Object.defineProperty(xhr, 'getAllResponseHeaders', {
                    configurable: true,
                    value: function () { return 'content-type: application/json; charset=utf-8\r\n'; }
                });
                Object.defineProperty(xhr, 'getResponseHeader', {
                    configurable: true,
                    value: function (name) {
                        return name && String(name).toLowerCase() === 'content-type'
                            ? 'application/json; charset=utf-8'
                            : null;
                    }
                });
                xhr._jfTcShortCircuited = true;
            } catch (_) {
                clearShortCircuitedXhrProps(xhr);
                return false;
            }

            window.setTimeout(function () {
                if (destroyed || xhr._jfTcAborted) {
                    return;
                }
                fireXhrEvent(xhr, 'readystatechange');
                fireXhrEvent(xhr, 'load');
                fireXhrEvent(xhr, 'loadend');
            }, 0);
            return true;
        }

        XHR.prototype.__jfTcPatched = true;
        XHR.prototype.open = function (method, url) {
            clearShortCircuitedXhrProps(this);
            var isGet = !method || String(method).toUpperCase() === 'GET';
            this._jfTcNativeThemeMode = isGet ? classifyNativeThemePath(extractPathFromFetchInput(url)) : null;
            this._jfTcNativeThemeUrl = url;
            this._jfTcAborted = false;
            this._jfTcRawText = null;
            this._jfTcStrippedText = null;
            this._jfTcRawObj = null;
            this._jfTcStrippedObj = null;
            return origOpen.apply(this, arguments);
        };

        if (typeof origAbort === 'function') {
            XHR.prototype.abort = function () {
                this._jfTcAborted = true;
                return origAbort.apply(this, arguments);
            };
        }

        XHR.prototype.send = function () {
            if (!this._jfTcNativeThemeMode) {
                return origSend.apply(this, arguments);
            }
            if (this._jfTcNativeThemeMode === 'songs' && tryShortCircuitThemeSongsXhr(this)) {
                return;
            }
            installXhrResponseOverride(this);
            return origSend.apply(this, arguments);
        };
    }

    function parseDetailsItemId() {
        var hash = (window.location && window.location.hash) || '';
        var lowerHash = hash.toLowerCase();
        if (lowerHash.indexOf('details') !== -1 || lowerHash.indexOf('itemdetails') !== -1) {
            var qIdx = hash.indexOf('?');
            if (qIdx >= 0) {
                var params = new URLSearchParams(hash.slice(qIdx + 1));
                var hashId = params.get('id') || params.get('Id');
                if (hashId && hashId.trim()) {
                    return hashId.trim();
                }
            }
        }

        var pathname = (window.location && window.location.pathname) || '';
        var search = (window.location && window.location.search) || '';
        var lowerPath = pathname.toLowerCase();
        if ((lowerPath.indexOf('/details') !== -1 || lowerPath.indexOf('/itemdetails') !== -1) && search) {
            var searchParams = new URLSearchParams(search);
            var queryId = searchParams.get('id') || searchParams.get('Id');
            if (queryId && queryId.trim()) {
                return queryId.trim();
            }
        }

        return null;
    }

    function isMediaPlayerRoute() {
        var hash = ((window.location && window.location.hash) || '').toLowerCase();
        return hash.indexOf('/video') !== -1
            || hash.indexOf('#!video') !== -1
            || hash.indexOf('/queue') !== -1
            || hash.indexOf('#!queue') !== -1;
    }

    function isRestrictedNonItemRoute() {
        var hash = ((window.location && window.location.hash) || '').toLowerCase();
        return hash.indexOf('/login') !== -1
            || hash.indexOf('selectserver') !== -1
            || hash.indexOf('wizard') !== -1
            || hash.indexOf('dashboard') !== -1;
    }

    function isElementVisible(el) {
        if (!el) {
            return false;
        }
        if (el.hidden) {
            return false;
        }
        if (el.classList && (el.classList.contains('hide') || el.classList.contains('hidden'))) {
            return false;
        }
        if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) {
            return false;
        }
        return true;
    }

    function isExternalMediaPlaying() {
        if (isMediaPlayerRoute()) {
            return true;
        }
        if (document.fullscreenElement) {
            return true;
        }
        if (document.querySelector) {
            var videoContainer = document.querySelector('.videoPlayerContainer');
            if (videoContainer && isElementVisible(videoContainer)) {
                return true;
            }
        }
        if (document.querySelectorAll) {
            var mediaEls = document.querySelectorAll('video, audio');
            for (var i = 0; i < mediaEls.length; i++) {
                var el = mediaEls[i];
                if (!el || el === ui.audio || el.id === AUDIO_ID) {
                    continue;
                }
                if (!el.paused && !el.ended) {
                    return true;
                }
            }
        }
        return false;
    }

    function formatTime(seconds) {
        if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) {
            return '0:00';
        }
        var total = Math.floor(seconds);
        var mins = Math.floor(total / 60);
        var secs = total % 60;
        return mins + ':' + (secs < 10 ? '0' : '') + secs;
    }

    function shuffleCopy(list) {
        var copy = list.slice();
        for (var i = copy.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var tmp = copy[i];
            copy[i] = copy[j];
            copy[j] = tmp;
        }
        return copy;
    }

    function getTargetAudioVolume() {
        return prefs.muted ? 0 : clamp(prefs.volume, 0, 1);
    }

    function cancelFade() {
        if (fadeRafId !== null && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(fadeRafId);
        }
        fadeRafId = null;
        if (fadeTimerId !== null) {
            window.clearTimeout(fadeTimerId);
            fadeTimerId = null;
        }
        state.fadingOut = false;
    }

    function fadeVolumeTo(targetVolume, durationMs, onComplete) {
        cancelFade();
        var audio = ui.audio;
        if (!audio) {
            if (onComplete) {
                onComplete();
            }
            return;
        }

        var clampedTarget = clamp(targetVolume, 0, 1);
        if (!durationMs || durationMs <= 0) {
            audio.volume = clampedTarget;
            if (onComplete) {
                onComplete();
            }
            return;
        }

        var startVolume = typeof audio.volume === 'number' ? clamp(audio.volume, 0, 1) : 0;
        if (Math.abs(startVolume - clampedTarget) < 0.005) {
            audio.volume = clampedTarget;
            if (onComplete) {
                onComplete();
            }
            return;
        }

        var startTime = Date.now();
        if (typeof window.requestAnimationFrame === 'function') {
            var step = function () {
                if (destroyed || !ui.audio) {
                    fadeRafId = null;
                    return;
                }
                var elapsed = Date.now() - startTime;
                var ratio = Math.min(1, elapsed / durationMs);
                ui.audio.volume = clamp(startVolume + (clampedTarget - startVolume) * ratio, 0, 1);
                if (ratio < 1) {
                    fadeRafId = window.requestAnimationFrame(step);
                } else {
                    fadeRafId = null;
                    if (onComplete) {
                        onComplete();
                    }
                }
            };
            fadeRafId = window.requestAnimationFrame(step);
        } else {
            fadeTimerId = window.setTimeout(function () {
                fadeTimerId = null;
                if (ui.audio) {
                    ui.audio.volume = clampedTarget;
                }
                if (onComplete) {
                    onComplete();
                }
            }, durationMs);
        }
    }

    function buildStreamUrl(track, useTranscodingFallback) {
        var token = state.token || getAuthToken() || '';
        var encodedToken = encodeURIComponent(token);
        if (useTranscodingFallback) {
            return buildApiUrl('/Audio/' + encodeURIComponent(track.id) + '/universal?ApiKey=' + encodedToken
                + '&container=mp3,aac,ogg,opus,flac,wav&audioCodec=mp3&transcodingContainer=mp3');
        }
        return buildApiUrl('/ThemeControl/Stream/' + encodeURIComponent(track.id) + '?ApiKey=' + encodedToken);
    }

    function buildOwnerImageUrl(data, token) {
        if (!data || !data.hasOwnerImage || !data.ownerId) {
            return '';
        }
        var url = buildApiUrl('/Items/' + encodeURIComponent(data.ownerId) + '/Images/Primary?maxWidth=96');
        if (data.ownerImageTag) {
            url += '&tag=' + encodeURIComponent(data.ownerImageTag);
        }
        if (token) {
            url += '&ApiKey=' + encodeURIComponent(token);
        }
        return url;
    }

    function updateNowPlayingBarOffset() {
        if (!ui.root || !document.querySelector) {
            return;
        }
        var offset = 20;
        var bar = document.querySelector('.nowPlayingBar');
        if (bar && isElementVisible(bar) && typeof bar.getBoundingClientRect === 'function') {
            var rect = bar.getBoundingClientRect();
            if (rect && rect.height > 0) {
                offset = Math.round(rect.height) + 16;
            }
        }
        if (ui.root.style && typeof ui.root.style.setProperty === 'function') {
            ui.root.style.setProperty('--jf-tc-bottom-offset', offset + 'px');
        }
    }

    function ensureDom() {
        if (ui.root && ui.root.isConnected && ui.audio) {
            return;
        }
        if (!document.body) {
            return;
        }

        var existingAudio = document.getElementById(AUDIO_ID);
        var audio = existingAudio || document.createElement('audio');
        audio.id = AUDIO_ID;
        audio.preload = 'auto';
        audio.style.display = 'none';
        if (!existingAudio) {
            document.body.appendChild(audio);
        }
        ui.audio = audio;

        audio.addEventListener('play', function () {
            state.playing = true;
            state.autoplayBlocked = false;
            renderUi();
        });
        audio.addEventListener('pause', function () {
            state.playing = false;
            renderUi();
        });
        audio.addEventListener('timeupdate', function () {
            updateProgressUi();
        });
        audio.addEventListener('loadedmetadata', function () {
            updateProgressUi();
        });
        audio.addEventListener('ended', function () {
            handleTrackEnded();
        });
        audio.addEventListener('error', function () {
            handleAudioError();
        });

        var existingRoot = document.getElementById(WIDGET_ID);
        if (existingRoot && existingRoot.parentNode) {
            existingRoot.parentNode.removeChild(existingRoot);
        }

        var root = document.createElement('div');
        root.id = WIDGET_ID;
        root.className = 'jf-tc-root jf-tc-pos-' + widgetPosition;
        root.setAttribute('role', 'region');
        root.setAttribute('aria-label', '主題曲播放器');

        var capsule = document.createElement('div');
        capsule.className = 'jf-tc-capsule';

        // Header row
        var header = document.createElement('div');
        header.className = 'jf-tc-header';

        var art = document.createElement('div');
        art.className = 'jf-tc-art';

        var artImg = document.createElement('img');
        artImg.className = 'jf-tc-art-img';
        artImg.alt = '';
        artImg.hidden = true;
        artImg.addEventListener('error', function () {
            artImg.hidden = true;
            artFallback.hidden = false;
            if (ui.orbBg) {
                ui.orbBg.hidden = true;
            }
        });

        var artFallback = document.createElement('span');
        artFallback.className = 'jf-tc-art-fallback';
        artFallback.innerHTML = SVG_ICONS.note;

        var artEq = document.createElement('span');
        artEq.className = 'jf-tc-art-eq';
        artEq.innerHTML = '<span class="jf-tc-eq-bar"></span><span class="jf-tc-eq-bar"></span><span class="jf-tc-eq-bar"></span>';

        art.appendChild(artImg);
        art.appendChild(artFallback);
        art.appendChild(artEq);

        var meta = document.createElement('div');
        meta.className = 'jf-tc-meta';

        var trackTitle = document.createElement('div');
        trackTitle.className = 'jf-tc-track-title';
        trackTitle.textContent = '主題曲';

        var subline = document.createElement('div');
        subline.className = 'jf-tc-subline';

        var ownerName = document.createElement('span');
        ownerName.className = 'jf-tc-owner-name';

        var trackBadge = document.createElement('span');
        trackBadge.className = 'jf-tc-track-badge';
        trackBadge.hidden = true;

        var statusHint = document.createElement('span');
        statusHint.className = 'jf-tc-status-hint';
        statusHint.textContent = '點擊播放';
        statusHint.hidden = true;

        subline.appendChild(ownerName);
        subline.appendChild(trackBadge);
        subline.appendChild(statusHint);
        meta.appendChild(trackTitle);
        meta.appendChild(subline);

        var headerActions = document.createElement('div');
        headerActions.className = 'jf-tc-header-actions';

        var btnAutoPlay = createIconButton('jf-tc-btn jf-tc-btn-autoplay', SVG_ICONS.autoplay, '自動播放開關');
        btnAutoPlay.addEventListener('click', function () {
            prefs.autoPlay = !prefs.autoPlay;
            savePrefs();
            renderUi();
        });

        var btnCollapse = createIconButton('jf-tc-btn jf-tc-btn-collapse', SVG_ICONS.collapse, '收合為迷你圓鈕');
        btnCollapse.addEventListener('click', function () {
            prefs.collapsed = true;
            savePrefs();
            renderUi();
        });

        var btnClose = createIconButton('jf-tc-btn jf-tc-btn-close', SVG_ICONS.close, '停止並關閉');
        btnClose.addEventListener('click', function () {
            state.dismissedOwnerId = state.currentOwnerId;
            stopAndHide(false);
        });

        headerActions.appendChild(btnAutoPlay);
        headerActions.appendChild(btnCollapse);
        headerActions.appendChild(btnClose);

        header.appendChild(art);
        header.appendChild(meta);
        header.appendChild(headerActions);

        // Progress row
        var progressRow = document.createElement('div');
        progressRow.className = 'jf-tc-progress-row';

        var timeCurrent = document.createElement('span');
        timeCurrent.className = 'jf-tc-time jf-tc-time-current';
        timeCurrent.textContent = '0:00';

        var seek = document.createElement('input');
        seek.type = 'range';
        seek.className = 'jf-tc-range jf-tc-seek';
        seek.min = '0';
        seek.max = '100';
        seek.step = '0.1';
        seek.value = '0';
        seek.setAttribute('aria-label', '播放進度');
        seek.addEventListener('mousedown', function () { isSeeking = true; });
        seek.addEventListener('touchstart', function () { isSeeking = true; });
        seek.addEventListener('input', function () {
            isSeeking = true;
            var dur = getEffectiveDuration();
            if (dur > 0) {
                var targetTime = (parseFloat(seek.value) / 100) * dur;
                timeCurrent.textContent = formatTime(targetTime);
                setRangeFill(seek, '--jf-tc-progress', parseFloat(seek.value));
            }
        });
        seek.addEventListener('change', function () {
            var dur = getEffectiveDuration();
            if (dur > 0 && ui.audio) {
                ui.audio.currentTime = clamp((parseFloat(seek.value) / 100) * dur, 0, dur);
            }
            isSeeking = false;
            updateProgressUi();
        });

        var timeTotal = document.createElement('span');
        timeTotal.className = 'jf-tc-time jf-tc-time-total';
        timeTotal.textContent = '0:00';

        progressRow.appendChild(timeCurrent);
        progressRow.appendChild(seek);
        progressRow.appendChild(timeTotal);

        // Controls row
        var controls = document.createElement('div');
        controls.className = 'jf-tc-controls';

        var transport = document.createElement('div');
        transport.className = 'jf-tc-transport';

        var btnPrev = createIconButton('jf-tc-btn jf-tc-btn-prev', SVG_ICONS.prev, '上一首主題曲');
        btnPrev.addEventListener('click', function () {
            switchTrack(-1);
        });

        var btnPlay = createIconButton('jf-tc-btn jf-tc-btn-play', SVG_ICONS.play, '播放 / 暫停');
        btnPlay.addEventListener('click', function () {
            togglePlayPause();
        });

        var btnNext = createIconButton('jf-tc-btn jf-tc-btn-next', SVG_ICONS.next, '下一首主題曲');
        btnNext.addEventListener('click', function () {
            switchTrack(1);
        });

        var btnLoop = createIconButton('jf-tc-btn jf-tc-btn-loop', SVG_ICONS.loop, '切換循環模式');
        var loopOneBadge = document.createElement('span');
        loopOneBadge.className = 'jf-tc-loop-one-badge';
        loopOneBadge.textContent = '1';
        loopOneBadge.hidden = true;
        btnLoop.appendChild(loopOneBadge);
        btnLoop.addEventListener('click', function () {
            cycleLoopMode();
        });

        transport.appendChild(btnPrev);
        transport.appendChild(btnPlay);
        transport.appendChild(btnNext);
        transport.appendChild(btnLoop);

        var volumeGroup = document.createElement('div');
        volumeGroup.className = 'jf-tc-volume-group';

        var btnMute = createIconButton('jf-tc-btn jf-tc-btn-mute', SVG_ICONS.volHigh, '靜音 / 取消靜音');
        btnMute.addEventListener('click', function () {
            toggleMute();
        });

        var volumeRange = document.createElement('input');
        volumeRange.type = 'range';
        volumeRange.className = 'jf-tc-range jf-tc-volume';
        volumeRange.min = '0';
        volumeRange.max = '100';
        volumeRange.step = '1';
        volumeRange.value = String(Math.round(prefs.volume * 100));
        volumeRange.setAttribute('aria-label', '音量');
        volumeRange.addEventListener('input', function () {
            var nextVol = clamp(parseFloat(volumeRange.value) / 100, 0, 1);
            prefs.volume = nextVol;
            if (nextVol > 0 && prefs.muted) {
                prefs.muted = false;
            }
            cancelFade();
            if (ui.audio) {
                ui.audio.volume = getTargetAudioVolume();
            }
            savePrefs();
            renderUi();
        });

        volumeGroup.appendChild(btnMute);
        volumeGroup.appendChild(volumeRange);

        controls.appendChild(transport);
        controls.appendChild(volumeGroup);

        capsule.appendChild(header);
        capsule.appendChild(progressRow);
        capsule.appendChild(controls);

        // Collapsed Mini Orb
        var orb = document.createElement('button');
        orb.type = 'button';
        orb.className = 'jf-tc-orb';
        orb.title = '展開主題曲控制面板';
        orb.setAttribute('aria-label', '展開主題曲控制面板');

        var orbBg = document.createElement('img');
        orbBg.className = 'jf-tc-orb-bg';
        orbBg.alt = '';
        orbBg.hidden = true;

        var orbIcon = document.createElement('span');
        orbIcon.className = 'jf-tc-orb-icon jf-tc-orb-note';
        orbIcon.innerHTML = SVG_ICONS.note;

        var orbEq = document.createElement('span');
        orbEq.className = 'jf-tc-orb-eq';
        orbEq.innerHTML = '<span class="jf-tc-eq-bar"></span><span class="jf-tc-eq-bar"></span><span class="jf-tc-eq-bar"></span>';

        orb.appendChild(orbBg);
        orb.appendChild(orbIcon);
        orb.appendChild(orbEq);
        orb.addEventListener('click', function () {
            prefs.collapsed = false;
            savePrefs();
            renderUi();
        });

        root.appendChild(capsule);
        root.appendChild(orb);
        document.body.appendChild(root);

        ui.root = root;
        ui.artImg = artImg;
        ui.artFallback = artFallback;
        ui.orbBg = orbBg;
        ui.trackTitle = trackTitle;
        ui.ownerName = ownerName;
        ui.trackBadge = trackBadge;
        ui.statusHint = statusHint;
        ui.seek = seek;
        ui.timeCurrent = timeCurrent;
        ui.timeTotal = timeTotal;
        ui.btnAutoPlay = btnAutoPlay;
        ui.btnCollapse = btnCollapse;
        ui.btnClose = btnClose;
        ui.btnPrev = btnPrev;
        ui.btnPlay = btnPlay;
        ui.btnNext = btnNext;
        ui.btnLoop = btnLoop;
        ui.loopOneBadge = loopOneBadge;
        ui.btnMute = btnMute;
        ui.volumeRange = volumeRange;
        ui.orb = orb;

        renderUi();
    }

    function createIconButton(className, svgMarkup, title) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = className;
        btn.title = title;
        btn.setAttribute('aria-label', title);
        btn.innerHTML = svgMarkup;
        return btn;
    }

    function setRangeFill(el, varName, percent) {
        if (el && el.style && typeof el.style.setProperty === 'function') {
            el.style.setProperty(varName, clamp(percent, 0, 100) + '%');
        }
    }

    function getCurrentTrack() {
        if (!state.tracks || state.tracks.length === 0) {
            return null;
        }
        return state.tracks[clamp(state.trackIndex, 0, state.tracks.length - 1)] || null;
    }

    function getEffectiveDuration() {
        if (ui.audio && typeof ui.audio.duration === 'number' && isFinite(ui.audio.duration) && ui.audio.duration > 0) {
            return ui.audio.duration;
        }
        var track = getCurrentTrack();
        if (track && typeof track.durationSeconds === 'number' && track.durationSeconds > 0) {
            return track.durationSeconds;
        }
        return 0;
    }

    function updateProgressUi() {
        if (!ui.seek || !ui.timeCurrent || !ui.timeTotal) {
            return;
        }
        var dur = getEffectiveDuration();
        var cur = ui.audio && typeof ui.audio.currentTime === 'number' && isFinite(ui.audio.currentTime)
            ? ui.audio.currentTime
            : 0;
        ui.timeTotal.textContent = formatTime(dur);
        if (!isSeeking) {
            ui.timeCurrent.textContent = formatTime(cur);
            var pct = dur > 0 ? clamp((cur / dur) * 100, 0, 100) : 0;
            ui.seek.value = String(pct);
            setRangeFill(ui.seek, '--jf-tc-progress', pct);
        }
    }

    function renderUi() {
        if (!ui.root) {
            return;
        }

        updateNowPlayingBarOffset();

        ui.root.classList.toggle('jf-tc-visible', !!state.visible);
        ui.root.classList.toggle('jf-tc-playing', !!state.playing);
        ui.root.classList.toggle('jf-tc-collapsed', !!prefs.collapsed);
        ui.root.classList.toggle('jf-tc-autoplay-blocked', !!state.autoplayBlocked);

        var track = getCurrentTrack();
        ui.trackTitle.textContent = track && track.name ? track.name : '主題曲';
        ui.ownerName.textContent = state.ownerName || '';

        var multi = state.tracks.length > 1;
        ui.trackBadge.hidden = !multi;
        if (multi) {
            ui.trackBadge.textContent = (state.trackIndex + 1) + ' / ' + state.tracks.length;
        }

        ui.statusHint.hidden = !state.autoplayBlocked;

        if (state.ownerImageUrl) {
            if (ui.artImg.src !== state.ownerImageUrl) {
                ui.artImg.src = state.ownerImageUrl;
            }
            ui.artImg.hidden = false;
            ui.artFallback.hidden = true;
            if (ui.orbBg) {
                if (ui.orbBg.src !== state.ownerImageUrl) {
                    ui.orbBg.src = state.ownerImageUrl;
                }
                ui.orbBg.hidden = false;
            }
        } else {
            ui.artImg.hidden = true;
            ui.artFallback.hidden = false;
            if (ui.orbBg) {
                ui.orbBg.hidden = true;
            }
        }

        ui.btnPrev.hidden = !multi;
        ui.btnNext.hidden = !multi;

        ui.btnPlay.innerHTML = state.playing ? SVG_ICONS.pause : SVG_ICONS.play;
        ui.btnPlay.title = state.playing ? '暫停主題曲' : '播放主題曲';
        ui.btnPlay.setAttribute('aria-label', ui.btnPlay.title);

        ui.btnAutoPlay.classList.toggle('jf-tc-active', !!prefs.autoPlay);
        ui.btnAutoPlay.title = prefs.autoPlay ? '自動播放：已開啟（點擊關閉）' : '自動播放：已關閉（點擊開啟）';
        ui.btnAutoPlay.setAttribute('aria-label', ui.btnAutoPlay.title);

        var isLoopOne = prefs.loopMode === 'one' || (prefs.loopMode === 'all' && !multi);
        var isLoopActive = prefs.loopMode !== 'off';
        ui.btnLoop.classList.toggle('jf-tc-active', isLoopActive);
        ui.loopOneBadge.hidden = !(prefs.loopMode === 'one');
        ui.btnLoop.title = prefs.loopMode === 'one'
            ? '循環模式：單曲循環'
            : (prefs.loopMode === 'all'
                ? (multi ? '循環模式：清單循環' : '循環模式：單曲循環')
                : '循環模式：不循環');
        ui.btnLoop.setAttribute('aria-label', ui.btnLoop.title);

        var effVol = getTargetAudioVolume();
        var volPct = Math.round(effVol * 100);
        ui.volumeRange.value = String(volPct);
        setRangeFill(ui.volumeRange, '--jf-tc-volume', volPct);

        if (prefs.muted || effVol <= 0.001) {
            ui.btnMute.innerHTML = SVG_ICONS.volMute;
            ui.btnMute.title = '取消靜音';
        } else if (effVol < 0.5) {
            ui.btnMute.innerHTML = SVG_ICONS.volLow;
            ui.btnMute.title = '靜音';
        } else {
            ui.btnMute.innerHTML = SVG_ICONS.volHigh;
            ui.btnMute.title = '靜音';
        }
        ui.btnMute.setAttribute('aria-label', ui.btnMute.title);

        if (ui.orb) {
            var orbTitle = (track && track.name ? track.name : '主題曲') + ' — 點擊展開控制列';
            ui.orb.title = orbTitle;
            ui.orb.setAttribute('aria-label', orbTitle);
        }

        updateProgressUi();
    }

    function loadTrack(index, shouldPlay, withFadeIn) {
        ensureDom();
        if (!ui.audio || !state.tracks || state.tracks.length === 0) {
            return;
        }

        state.trackIndex = ((index % state.tracks.length) + state.tracks.length) % state.tracks.length;
        var track = state.tracks[state.trackIndex];
        var preferFallback = track.browserPlayable === false && cfg.allowAudioTranscodingFallback !== false;
        state.usedFallbackStream = preferFallback;
        state.autoplayBlocked = false;

        cancelFade();
        ui.audio.pause();
        ui.audio.src = buildStreamUrl(track, preferFallback);
        if (typeof ui.audio.load === 'function') {
            ui.audio.load();
        }

        if (shouldPlay && !isExternalMediaPlaying()) {
            startPlayback(withFadeIn);
        } else {
            ui.audio.volume = getTargetAudioVolume();
            state.playing = false;
            renderUi();
        }
    }

    function startPlayback(withFadeIn) {
        if (!ui.audio) {
            return;
        }

        var targetVol = getTargetAudioVolume();
        if (withFadeIn && fadeDurationMs > 0 && targetVol > 0) {
            ui.audio.volume = 0;
        } else {
            ui.audio.volume = targetVol;
        }

        var playPromise;
        try {
            playPromise = ui.audio.play();
        } catch (err) {
            handlePlayRejection(err);
            return;
        }

        if (playPromise && typeof playPromise.then === 'function') {
            playPromise.then(function () {
                if (destroyed) {
                    return;
                }
                state.playing = true;
                state.autoplayBlocked = false;
                if (withFadeIn && fadeDurationMs > 0 && targetVol > 0) {
                    fadeVolumeTo(targetVol, fadeDurationMs);
                } else if (ui.audio) {
                    ui.audio.volume = targetVol;
                }
                renderUi();
            }).catch(function (err) {
                handlePlayRejection(err);
            });
        } else {
            state.playing = true;
            state.autoplayBlocked = false;
            if (withFadeIn && fadeDurationMs > 0 && targetVol > 0) {
                fadeVolumeTo(targetVol, fadeDurationMs);
            }
            renderUi();
        }
    }

    function handlePlayRejection(err) {
        var name = err && err.name ? String(err.name) : '';
        if (name === 'AbortError') {
            return;
        }
        state.playing = false;
        state.autoplayBlocked = true;
        if (ui.audio) {
            ui.audio.volume = getTargetAudioVolume();
        }
        renderUi();
    }

    function handleAudioError() {
        var track = getCurrentTrack();
        if (!track || state.usedFallbackStream || cfg.allowAudioTranscodingFallback === false || !ui.audio) {
            state.playing = false;
            renderUi();
            return;
        }

        state.usedFallbackStream = true;
        var wasPlaying = state.playing || prefs.autoPlay;
        ui.audio.src = buildStreamUrl(track, true);
        if (typeof ui.audio.load === 'function') {
            ui.audio.load();
        }
        if (wasPlaying && !isExternalMediaPlaying()) {
            startPlayback(false);
        }
    }

    function handleTrackEnded() {
        if (!state.tracks || state.tracks.length === 0) {
            state.playing = false;
            renderUi();
            return;
        }

        var multi = state.tracks.length > 1;
        if (prefs.loopMode === 'one' || (prefs.loopMode === 'all' && !multi)) {
            if (ui.audio) {
                ui.audio.currentTime = 0;
                startPlayback(false);
            }
            return;
        }

        if (prefs.loopMode === 'all' && multi) {
            loadTrack(state.trackIndex + 1, true, false);
            return;
        }

        if (multi && state.trackIndex + 1 < state.tracks.length) {
            loadTrack(state.trackIndex + 1, true, false);
            return;
        }

        state.playing = false;
        renderUi();
    }

    function togglePlayPause() {
        if (!ui.audio || state.tracks.length === 0) {
            return;
        }
        cancelFade();
        if (state.playing && !ui.audio.paused) {
            ui.audio.pause();
            state.playing = false;
            renderUi();
        } else {
            startPlayback(false);
        }
    }

    function switchTrack(delta) {
        if (state.tracks.length <= 1) {
            return;
        }
        var shouldPlay = state.playing || prefs.autoPlay;
        loadTrack(state.trackIndex + delta, shouldPlay, false);
    }

    function cycleLoopMode() {
        var multi = state.tracks.length > 1;
        if (!multi) {
            prefs.loopMode = prefs.loopMode === 'off' ? 'one' : 'off';
        } else if (prefs.loopMode === 'all') {
            prefs.loopMode = 'one';
        } else if (prefs.loopMode === 'one') {
            prefs.loopMode = 'off';
        } else {
            prefs.loopMode = 'all';
        }
        savePrefs();
        renderUi();
    }

    function toggleMute() {
        prefs.muted = !prefs.muted;
        if (!prefs.muted && prefs.volume <= 0.001) {
            prefs.volume = defaultVolume > 0 ? defaultVolume : 0.35;
        }
        cancelFade();
        if (ui.audio) {
            ui.audio.volume = getTargetAudioVolume();
        }
        savePrefs();
        renderUi();
    }

    function stopAndHide(immediate) {
        if (!state.visible && !state.playing && !state.currentOwnerId) {
            return;
        }

        var finalize = function () {
            cancelFade();
            if (ui.audio) {
                ui.audio.pause();
                ui.audio.removeAttribute('src');
                if (typeof ui.audio.load === 'function') {
                    ui.audio.load();
                }
            }
            state.playing = false;
            state.visible = false;
            state.autoplayBlocked = false;
            state.currentItemId = null;
            state.currentOwnerId = null;
            state.ownerName = '';
            state.ownerImageUrl = '';
            state.tracks = [];
            state.trackIndex = 0;
            renderUi();
        };

        if (immediate || !ui.audio || ui.audio.paused || fadeDurationMs <= 0) {
            finalize();
            return;
        }

        state.fadingOut = true;
        state.visible = false;
        renderUi();
        fadeVolumeTo(0, fadeDurationMs, finalize);
    }

    function fetchItemThemes(itemId, token) {
        var cacheKey = normalizeId(token) + ':' + normalizeId(itemId);
        var cached = themeCache[cacheKey];
        if (cached && (Date.now() - cached.ts) < CACHE_TTL_MS) {
            return Promise.resolve(cached.data);
        }

        if (!nativeFetch) {
            return Promise.resolve(null);
        }

        var url = buildApiUrl('/ThemeControl/Items/' + encodeURIComponent(itemId) + '/Themes');
        var headers = { 'Accept': 'application/json' };
        if (token) {
            headers['Authorization'] = 'MediaBrowser Token="' + token + '"';
        }

        return nativeFetch(url, {
            method: 'GET',
            headers: headers,
            credentials: 'same-origin'
        }).then(function (res) {
            if (!res || !res.ok) {
                return null;
            }
            return res.json().then(function (data) {
                var normalized = normalizeThemeResponse(data);
                themeCache[cacheKey] = { ts: Date.now(), data: normalized };
                return normalized;
            });
        }).catch(function () {
            return null;
        });
    }

    function applyResolvedThemes(itemId, rawData, token) {
        var data = normalizeThemeResponse(rawData);
        if (!data || !Array.isArray(data.tracks) || data.tracks.length === 0) {
            stopAndHide(false);
            return;
        }

        var ownerId = normalizeId(data.ownerId || itemId);
        state.currentItemId = normalizeId(itemId);
        state.token = token;

        // Same owner (e.g. Series -> Season -> Episode): preserve continuous playback seamlessly!
        if (state.currentOwnerId && state.currentOwnerId === ownerId) {
            if (state.dismissedOwnerId === ownerId) {
                return;
            }
            if (state.fadingOut) {
                cancelFade();
                state.visible = true;
                fadeVolumeTo(getTargetAudioVolume(), Math.min(fadeDurationMs, 350));
            } else {
                state.visible = true;
            }
            renderUi();
            return;
        }

        // Different owner: reset dismissal and switch tracks
        state.dismissedOwnerId = null;
        state.currentOwnerId = ownerId;
        state.ownerName = data.ownerName || '';
        state.ownerImageUrl = buildOwnerImageUrl(data, token);
        state.tracks = (cfg.shuffleMultipleThemes && data.tracks.length > 1)
            ? shuffleCopy(data.tracks)
            : data.tracks.slice();
        state.trackIndex = 0;
        state.visible = true;

        ensureDom();
        loadTrack(0, prefs.autoPlay && !isExternalMediaPlaying(), true);
        renderUi();
    }

    function syncRoute(force) {
        if (destroyed) {
            return;
        }

        if (isExternalMediaPlaying()) {
            lastObservedRouteKey = '__media__';
            stopAndHide(true);
            return;
        }

        if (isRestrictedNonItemRoute()) {
            lastObservedRouteKey = '__restricted__';
            stopAndHide(false);
            return;
        }

        var itemId = parseDetailsItemId();
        var token = getAuthToken();
        var routeKey = (itemId ? normalizeId(itemId) : '') + '|' + (token || '');

        if (!force && routeKey === lastObservedRouteKey) {
            updateNowPlayingBarOffset();
            return;
        }
        lastObservedRouteKey = routeKey;

        if (!itemId || !token) {
            stopAndHide(false);
            return;
        }

        var mySeq = ++routeSeq;
        fetchItemThemes(itemId, token).then(function (data) {
            if (destroyed || mySeq !== routeSeq) {
                return;
            }
            if (isExternalMediaPlaying()) {
                stopAndHide(true);
                return;
            }
            applyResolvedThemes(itemId, data, token);
        });
    }

    function onExternalMediaPlay(event) {
        var target = event && event.target;
        if (!target || target === ui.audio || target.id === AUDIO_ID) {
            return;
        }
        var tag = target.tagName ? String(target.tagName).toUpperCase() : '';
        if (tag === 'VIDEO' || tag === 'AUDIO') {
            stopAndHide(true);
        }
    }

    function wrapHistoryMethods() {
        if (!window.history) {
            return;
        }
        var origPush = window.history.pushState;
        if (typeof origPush === 'function') {
            window.history.pushState = function () {
                var ret = origPush.apply(this, arguments);
                window.setTimeout(function () { syncRoute(false); }, 0);
                return ret;
            };
        }
        var origReplace = window.history.replaceState;
        if (typeof origReplace === 'function') {
            window.history.replaceState = function () {
                var ret = origReplace.apply(this, arguments);
                window.setTimeout(function () { syncRoute(false); }, 0);
                return ret;
            };
        }
    }

    function bootstrap() {
        installNativeThemeSuppressor();
        wrapHistoryMethods();

        window.addEventListener('hashchange', function () { syncRoute(false); });
        window.addEventListener('popstate', function () { syncRoute(false); });
        document.addEventListener('viewshow', function () { syncRoute(false); }, true);
        document.addEventListener('play', onExternalMediaPlay, true);
        document.addEventListener('fullscreenchange', function () {
            if (document.fullscreenElement) {
                stopAndHide(true);
            }
        });

        pollIntervalId = window.setInterval(function () {
            syncRoute(false);
        }, ROUTE_POLL_MS);

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', function () {
                ensureDom();
                syncRoute(true);
            });
        } else {
            ensureDom();
            syncRoute(true);
        }
    }

    window.__JELLYFIN_THEMECONTROL_API__ = {
        getState: function () {
            return {
                visible: state.visible,
                playing: state.playing,
                fadingOut: state.fadingOut,
                autoplayBlocked: state.autoplayBlocked,
                currentItemId: state.currentItemId,
                currentOwnerId: state.currentOwnerId,
                ownerName: state.ownerName,
                trackIndex: state.trackIndex,
                trackCount: state.tracks.length,
                prefs: Object.assign({}, prefs)
            };
        },
        syncRoute: function () { syncRoute(true); },
        destroy: function () {
            destroyed = true;
            cancelFade();
            if (pollIntervalId !== null) {
                window.clearInterval(pollIntervalId);
                pollIntervalId = null;
            }
            stopAndHide(true);
        }
    };

    bootstrap();
})();
