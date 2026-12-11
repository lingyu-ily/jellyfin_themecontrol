import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const scriptPath = path.resolve(
    __dirname,
    '../../src/Jellyfin.Plugin.ThemeControl/Web/theme-control.js'
);
const themeControlScript = fs.readFileSync(scriptPath, 'utf8');

class MockClassList {
    constructor(el) {
        this._el = el;
    }

    _list() {
        return (this._el._className || '').split(/\s+/).filter(Boolean);
    }

    contains(cls) {
        return this._list().includes(cls);
    }

    add(...classes) {
        const set = new Set(this._list());
        for (const c of classes) {
            if (c) set.add(c);
        }
        this._el._className = Array.from(set).join(' ');
    }

    remove(...classes) {
        const set = new Set(this._list());
        for (const c of classes) {
            set.delete(c);
        }
        this._el._className = Array.from(set).join(' ');
    }

    toggle(cls, force) {
        const has = this.contains(cls);
        const shouldHave = typeof force === 'boolean' ? force : !has;
        if (shouldHave) {
            this.add(cls);
        } else {
            this.remove(cls);
        }
        return shouldHave;
    }
}

class MockStyle {
    constructor() {
        this._props = new Map();
        this.display = '';
        this.visibility = '';
    }

    setProperty(name, value) {
        this._props.set(name, String(value));
    }

    getPropertyValue(name) {
        return this._props.get(name) || '';
    }
}

class MockElement {
    constructor(tagName, ownerDocument) {
        this.nodeType = 1;
        this.tagName = tagName.toUpperCase();
        this.ownerDocument = ownerDocument;
        this._id = '';
        this._className = '';
        this.classList = new MockClassList(this);
        this.attributes = new Map();
        this.style = new MockStyle();
        this.hidden = false;
        this.children = [];
        this.parentNode = null;
        this.textContent = '';
        this.innerHTML = '';
        this.value = '';
        this.title = '';
        this.src = '';
        this.alt = '';
        this.type = '';
        this.min = '';
        this.max = '';
        this.step = '';
        this._listeners = new Map();
    }

    get id() {
        return this._id;
    }

    set id(val) {
        this._id = String(val || '');
        if (this._id) {
            this.attributes.set('id', this._id);
        } else {
            this.attributes.delete('id');
        }
    }

    get className() {
        return this._className;
    }

    set className(val) {
        this._className = String(val || '');
    }

    get isConnected() {
        let cur = this;
        while (cur) {
            if (cur === this.ownerDocument.documentElement) {
                return true;
            }
            cur = cur.parentNode;
        }
        return false;
    }

    setAttribute(name, value) {
        const s = String(value);
        this.attributes.set(name, s);
        if (name === 'id') this._id = s;
        if (name === 'class') this._className = s;
    }

    getAttribute(name) {
        return this.attributes.has(name) ? this.attributes.get(name) : null;
    }

    removeAttribute(name) {
        this.attributes.delete(name);
        if (name === 'src') {
            this.src = '';
        }
    }

    appendChild(child) {
        if (child.parentNode) {
            child.parentNode.removeChild(child);
        }
        child.parentNode = this;
        this.children.push(child);
        return child;
    }

    removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) {
            this.children.splice(idx, 1);
            child.parentNode = null;
        }
        return child;
    }

    addEventListener(type, listener) {
        if (!this._listeners.has(type)) {
            this._listeners.set(type, []);
        }
        this._listeners.get(type).push(listener);
    }

    dispatchEvent(event) {
        const evt = typeof event === 'string' ? { type: event } : event;
        evt.target = evt.target || this;
        const handlers = this._listeners.get(evt.type) || [];
        for (const fn of handlers) {
            fn.call(this, evt);
        }
    }

    click() {
        this.dispatchEvent({ type: 'click', target: this });
    }

    querySelector(selector) {
        return this.querySelectorAll(selector)[0] || null;
    }

    querySelectorAll(selector) {
        const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
        const results = [];
        const walk = (node) => {
            for (const child of node.children) {
                if (parts.some((sel) => matchesSimpleSelector(child, sel))) {
                    results.push(child);
                }
                walk(child);
            }
        };
        walk(this);
        return results;
    }
}

class MockAudioElement extends MockElement {
    constructor(ownerDocument, options = {}) {
        super('audio', ownerDocument);
        this.paused = true;
        this.ended = false;
        this.volume = 1;
        this.currentTime = 0;
        this.duration = 120;
        this.playCalls = 0;
        this.pauseCalls = 0;
        this.loadCalls = 0;
        this._rejectPlayWith = options.rejectPlayWith || null;
    }

    play() {
        this.playCalls += 1;
        if (this._rejectPlayWith) {
            return Promise.reject(this._rejectPlayWith);
        }
        this.paused = false;
        this.ended = false;
        this.dispatchEvent({ type: 'play', target: this });
        return Promise.resolve();
    }

    pause() {
        this.pauseCalls += 1;
        const wasPlaying = !this.paused;
        this.paused = true;
        if (wasPlaying) {
            this.dispatchEvent({ type: 'pause', target: this });
        }
    }

    load() {
        this.loadCalls += 1;
    }
}

function matchesSimpleSelector(el, sel) {
    if (sel.startsWith('#')) {
        return el.id === sel.slice(1);
    }
    if (sel.startsWith('.')) {
        return el.classList.contains(sel.slice(1));
    }
    return el.tagName.toLowerCase() === sel.toLowerCase();
}

function createHarness(options = {}) {
    const storageMap = new Map(Object.entries(options.initialStorage || {}));
    if (!storageMap.has('jellyfin_credentials')) {
        storageMap.set('jellyfin_credentials', JSON.stringify({
            Servers: [{
                Id: 'srv-1',
                ManualAddress: 'http://localhost:8096',
                UserId: 'user-1',
                AccessToken: 'tok-abc'
            }]
        }));
    }

    const docListeners = new Map();
    const winListeners = new Map();
    const audioOptions = { rejectPlayWith: options.rejectPlayWith || null };
    let createdAudio = null;

    const document = {
        readyState: 'complete',
        fullscreenElement: null,
        documentElement: null,
        body: null,
        createElement(tag) {
            if (tag.toLowerCase() === 'audio') {
                createdAudio = new MockAudioElement(document, audioOptions);
                return createdAudio;
            }
            return new MockElement(tag, document);
        },
        getElementById(id) {
            return document.documentElement.querySelector('#' + id);
        },
        querySelector(sel) {
            return document.documentElement.querySelector(sel);
        },
        querySelectorAll(sel) {
            return document.documentElement.querySelectorAll(sel);
        },
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        dispatchEvent(evt) {
            const list = docListeners.get(evt.type) || [];
            for (const fn of list) fn(evt);
        }
    };

    document.documentElement = new MockElement('html', document);
    document.body = new MockElement('body', document);
    document.documentElement.appendChild(document.body);

    const fetchCalls = [];
    const fetchHandler = options.fetchHandler || (async () => ({
        ok: true,
        status: 200,
        json: async () => ({ tracks: [] }),
        text: async () => JSON.stringify({ tracks: [] })
    }));

    const xhrCalls = [];
    const xhrHandler = options.xhrHandler || (() => ({
        status: 200,
        statusText: 'OK',
        body: '{}'
    }));

    class MockXMLHttpRequest {
        constructor() {
            this.readyState = 0;
            this.status = 0;
            this.statusText = '';
            this.responseType = '';
            this.responseURL = '';
            this._rawText = '';
            this._rawJson = null;
            this._method = 'GET';
            this._url = '';
            this._listeners = new Map();
            this.onreadystatechange = null;
            this.onload = null;
            this.onloadend = null;
        }

        get responseText() {
            return this._rawText;
        }

        get response() {
            return this.responseType === 'json' ? this._rawJson : this._rawText;
        }

        open(method, url) {
            this._method = method;
            this._url = url;
            this.readyState = 1;
        }

        send(body) {
            xhrCalls.push({ method: this._method, url: this._url, body });
            const res = xhrHandler(this._method, this._url, body) || { status: 200, statusText: 'OK', body: '{}' };
            this.status = typeof res.status === 'number' ? res.status : 200;
            this.statusText = res.statusText || 'OK';
            this.responseURL = String(this._url || '');
            if (typeof res.body === 'string') {
                this._rawText = res.body;
                try {
                    this._rawJson = JSON.parse(res.body);
                } catch (_) {
                    this._rawJson = null;
                }
            } else {
                this._rawJson = res.body;
                this._rawText = JSON.stringify(res.body);
            }
            this.readyState = 4;
            this.dispatchEvent({ type: 'readystatechange', target: this });
            this.dispatchEvent({ type: 'load', target: this });
            this.dispatchEvent({ type: 'loadend', target: this });
        }

        abort() {
            this.readyState = 0;
        }

        addEventListener(type, fn) {
            if (!this._listeners.has(type)) this._listeners.set(type, []);
            this._listeners.get(type).push(fn);
        }

        dispatchEvent(evt) {
            const eventObj = typeof evt === 'string' ? { type: evt, target: this } : evt;
            const onHandler = this['on' + eventObj.type];
            if (typeof onHandler === 'function') {
                onHandler.call(this, eventObj);
            }
            const list = this._listeners.get(eventObj.type) || [];
            for (const fn of list) {
                fn.call(this, eventObj);
            }
        }

        getAllResponseHeaders() {
            return 'content-type: application/json; charset=utf-8\r\n';
        }

        getResponseHeader(name) {
            return name && String(name).toLowerCase() === 'content-type'
                ? 'application/json; charset=utf-8'
                : null;
        }
    }

    const windowObj = {
        document,
        XMLHttpRequest: MockXMLHttpRequest,
        location: {
            origin: 'http://localhost:8096',
            pathname: '/web/index.html',
            search: '',
            hash: options.initialHash || '#/home'
        },
        history: {
            pushState(_state, _title, url) {
                if (typeof url === 'string' && url.includes('#')) {
                    windowObj.location.hash = url.slice(url.indexOf('#'));
                }
            },
            replaceState(_state, _title, url) {
                if (typeof url === 'string' && url.includes('#')) {
                    windowObj.location.hash = url.slice(url.indexOf('#'));
                }
            }
        },
        localStorage: {
            getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
            setItem: (k, v) => storageMap.set(k, String(v)),
            removeItem: (k) => storageMap.delete(k)
        },
        fetch: async (input, init) => {
            fetchCalls.push({ input, init });
            return fetchHandler(input, init);
        },
        URL,
        URLSearchParams,
        console,
        setTimeout: (fn) => {
            // Execute timer callbacks manually or immediately in zero-fade tests
            return setTimeout(fn, 0);
        },
        clearTimeout,
        setInterval: () => 1,
        clearInterval: () => {},
        addEventListener(type, fn) {
            if (!winListeners.has(type)) winListeners.set(type, []);
            winListeners.get(type).push(fn);
        },
        dispatchEvent(evt) {
            const list = winListeners.get(evt.type) || [];
            for (const fn of list) fn(evt);
        },
        __JELLYFIN_THEMECONTROL_CONFIG__: Object.assign({
            enabled: true,
            autoPlay: true,
            inheritFromParent: true,
            defaultVolumePercent: 35,
            loopByDefault: true,
            shuffleMultipleThemes: false,
            fadeDurationMs: 0,
            widgetPosition: 'bottom-right',
            suppressNativeThemeSongs: true,
            allowAudioTranscodingFallback: true,
            baseUrl: '',
            serverId: 'srv-1'
        }, options.config || {})
    };

    windowObj.window = windowObj;
    const context = vm.createContext(windowObj);
    vm.runInContext(themeControlScript, context);

    return {
        window: windowObj,
        document,
        storageMap,
        fetchCalls,
        xhrCalls,
        getAudio: () => createdAudio,
        getWidget: () => document.getElementById('jf-theme-control-widget'),
        getApi: () => windowObj.__JELLYFIN_THEMECONTROL_API__,
        async navigate(hash) {
            windowObj.location.hash = hash;
            windowObj.dispatchEvent({ type: 'hashchange' });
            await flushMicrotasks();
        }
    };
}

async function flushMicrotasks() {
    for (let i = 0; i < 12; i++) {
        await Promise.resolve();
    }
    await new Promise((resolve) => setImmediate(resolve));
}

test('entering details page with themes auto-plays and renders floating capsule, and preserves playback across same owner', async () => {
    const themeResponses = {
        series1: {
            itemId: 'series1',
            ownerId: 'series1',
            ownerName: 'Frieren',
            ownerType: 'Series',
            hasOwnerImage: true,
            ownerImageTag: 'img1',
            tracks: [
                { id: 't1', name: 'Brave', durationSeconds: 95, container: 'mp3', mimeType: 'audio/mpeg', browserPlayable: true, trackIndex: 0 },
                { id: 't2', name: 'Anytime Anywhere', durationSeconds: 110, container: 'mp3', mimeType: 'audio/mpeg', browserPlayable: true, trackIndex: 1 }
            ]
        },
        ep1: {
            itemId: 'ep1',
            ownerId: 'series1',
            ownerName: 'Frieren',
            ownerType: 'Series',
            hasOwnerImage: true,
            ownerImageTag: 'img1',
            tracks: [
                { id: 't1', name: 'Brave', durationSeconds: 95, container: 'mp3', mimeType: 'audio/mpeg', browserPlayable: true, trackIndex: 0 },
                { id: 't2', name: 'Anytime Anywhere', durationSeconds: 110, container: 'mp3', mimeType: 'audio/mpeg', browserPlayable: true, trackIndex: 1 }
            ]
        }
    };

    const h = createHarness({
        initialHash: '#/details?id=series1',
        fetchHandler: async (url) => {
            const match = String(url).match(/\/ThemeControl\/Items\/([^/]+)\/Themes/);
            const data = match ? themeResponses[match[1]] : null;
            return {
                ok: !!data,
                status: data ? 200 : 404,
                json: async () => data,
                text: async () => JSON.stringify(data)
            };
        }
    });

    await flushMicrotasks();

    const audio = h.getAudio();
    const widget = h.getWidget();
    assert.ok(audio);
    assert.ok(widget);
    assert.equal(widget.classList.contains('jf-tc-visible'), true);
    assert.equal(widget.classList.contains('jf-tc-playing'), true);
    assert.equal(audio.paused, false);
    assert.equal(audio.playCalls, 1);
    assert.match(audio.src, /\/ThemeControl\/Stream\/t1\?ApiKey=tok-abc$/);
    assert.equal(widget.querySelector('.jf-tc-track-title').textContent, 'Brave');
    assert.equal(widget.querySelector('.jf-tc-owner-name').textContent, 'Frieren');
    assert.equal(widget.querySelector('.jf-tc-track-badge').textContent, '1 / 2');

    // Navigate from Series -> Episode of the same Series (same ownerId) => seamless continuity!
    await h.navigate('#/details?id=ep1');
    assert.equal(audio.playCalls, 1, 'must not restart playback when ownerId is unchanged');
    assert.equal(audio.paused, false);
    assert.equal(widget.classList.contains('jf-tc-visible'), true);

    // Leave to Home => stops and hides widget
    await h.navigate('#/home');
    assert.equal(audio.paused, true);
    assert.equal(widget.classList.contains('jf-tc-visible'), false);
    h.getApi().destroy();
});

test('widget controls: next track, loop cycle, mute/volume, collapse orb, and autoplay toggle persist to localStorage', async () => {
    const h = createHarness({
        initialHash: '#/details?id=movie1',
        fetchHandler: async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                itemId: 'movie1',
                ownerId: 'movie1',
                ownerName: 'Dune',
                ownerType: 'Movie',
                hasOwnerImage: false,
                tracks: [
                    { id: 't1', name: 'Track One', durationSeconds: 90, container: 'mp3', mimeType: 'audio/mpeg', browserPlayable: true, trackIndex: 0 },
                    { id: 't2', name: 'Track Two', durationSeconds: 100, container: 'mp3', mimeType: 'audio/mpeg', browserPlayable: true, trackIndex: 1 }
                ]
            })
        })
    });

    await flushMicrotasks();
    const widget = h.getWidget();
    const audio = h.getAudio();

    // Next track
    widget.querySelector('.jf-tc-btn-next').click();
    assert.equal(widget.querySelector('.jf-tc-track-title').textContent, 'Track Two');
    assert.match(audio.src, /\/ThemeControl\/Stream\/t2\?ApiKey=tok-abc$/);

    // Cycle loop mode: all -> one -> off
    const btnLoop = widget.querySelector('.jf-tc-btn-loop');
    btnLoop.click();
    assert.equal(h.getApi().getState().prefs.loopMode, 'one');
    btnLoop.click();
    assert.equal(h.getApi().getState().prefs.loopMode, 'off');

    // Mute toggle
    widget.querySelector('.jf-tc-btn-mute').click();
    assert.equal(audio.volume, 0);
    assert.equal(h.getApi().getState().prefs.muted, true);

    // Collapse to mini orb and expand back
    widget.querySelector('.jf-tc-btn-collapse').click();
    assert.equal(widget.classList.contains('jf-tc-collapsed'), true);
    widget.querySelector('.jf-tc-orb').click();
    assert.equal(widget.classList.contains('jf-tc-collapsed'), false);

    // Toggle autoplay preference off
    widget.querySelector('.jf-tc-btn-autoplay').click();
    const saved = JSON.parse(h.storageMap.get('jf_themecontrol_prefs_v1'));
    assert.equal(saved.autoPlay, false);
    assert.equal(saved.muted, true);
    assert.equal(saved.loopMode, 'off');

    h.getApi().destroy();
});

test('autoplay disabled preference shows widget in ready paused state without calling play()', async () => {
    const h = createHarness({
        initialHash: '#/details?id=movie1',
        initialStorage: {
            jf_themecontrol_prefs_v1: JSON.stringify({
                volume: 0.4,
                muted: false,
                autoPlay: false,
                loopMode: 'all',
                collapsed: false
            })
        },
        fetchHandler: async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                itemId: 'movie1',
                ownerId: 'movie1',
                ownerName: 'Interstellar',
                ownerType: 'Movie',
                hasOwnerImage: false,
                tracks: [{ id: 't1', name: 'Cornfield Chase', durationSeconds: 120, container: 'mp3', mimeType: 'audio/mpeg', browserPlayable: true, trackIndex: 0 }]
            })
        })
    });

    await flushMicrotasks();
    const audio = h.getAudio();
    const widget = h.getWidget();

    assert.equal(widget.classList.contains('jf-tc-visible'), true);
    assert.equal(audio.playCalls, 0);
    assert.equal(audio.paused, true);

    // Clicking play starts playback
    widget.querySelector('.jf-tc-btn-play').click();
    await flushMicrotasks();
    assert.equal(audio.playCalls, 1);
    assert.equal(audio.paused, false);
    h.getApi().destroy();
});

test('external video playback stops theme audio immediately and hides widget', async () => {
    const h = createHarness({
        initialHash: '#/details?id=movie1',
        fetchHandler: async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                itemId: 'movie1',
                ownerId: 'movie1',
                ownerName: 'Matrix',
                ownerType: 'Movie',
                hasOwnerImage: false,
                tracks: [{ id: 't1', name: 'Main Theme', durationSeconds: 100, container: 'mp3', mimeType: 'audio/mpeg', browserPlayable: true, trackIndex: 0 }]
            })
        })
    });

    await flushMicrotasks();
    const audio = h.getAudio();
    const widget = h.getWidget();
    assert.equal(audio.paused, false);

    const videoEl = h.document.createElement('video');
    h.document.dispatchEvent({ type: 'play', target: videoEl });

    assert.equal(audio.paused, true);
    assert.equal(widget.classList.contains('jf-tc-visible'), false);
    h.getApi().destroy();
});

test('browser autoplay NotAllowedError keeps widget visible with click-to-play hint', async () => {
    const err = new Error('Autoplay blocked');
    err.name = 'NotAllowedError';

    const h = createHarness({
        initialHash: '#/details?id=movie1',
        rejectPlayWith: err,
        fetchHandler: async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                itemId: 'movie1',
                ownerId: 'movie1',
                ownerName: 'Inception',
                ownerType: 'Movie',
                hasOwnerImage: false,
                tracks: [{ id: 't1', name: 'Time', durationSeconds: 200, container: 'mp3', mimeType: 'audio/mpeg', browserPlayable: true, trackIndex: 0 }]
            })
        })
    });

    await flushMicrotasks();
    const widget = h.getWidget();

    assert.equal(widget.classList.contains('jf-tc-visible'), true);
    assert.equal(widget.classList.contains('jf-tc-autoplay-blocked'), true);
    assert.equal(widget.querySelector('.jf-tc-status-hint').hidden, false);
    h.getApi().destroy();
});

test('native Jellyfin ThemeSongs and ThemeMedia requests are suppressed while preserving ThemeVideosResult', async () => {
    const h = createHarness({
        initialHash: '#/home',
        fetchHandler: async (url) => {
            if (String(url).includes('/ThemeMedia')) {
                const payload = {
                    ThemeSongsResult: { Items: [{ Id: 'native-song' }], TotalRecordCount: 1, OwnerId: 'item1' },
                    ThemeVideosResult: { Items: [{ Id: 'native-video' }], TotalRecordCount: 1, OwnerId: 'item1' },
                    SoundtrackSongsResult: { Items: [], TotalRecordCount: 0 }
                };
                return {
                    ok: true,
                    status: 200,
                    text: async () => JSON.stringify(payload),
                    json: async () => payload
                };
            }
            return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' };
        }
    });

    const songsRes = await h.window.fetch('/Items/item1/ThemeSongs?inheritFromParent=true');
    const songsJson = await songsRes.json();
    assert.equal(songsJson.Items.length, 0);
    assert.equal(songsJson.TotalRecordCount, 0);

    const mediaRes = await h.window.fetch('/Items/item1/ThemeMedia?inheritFromParent=true');
    const mediaJson = await mediaRes.json();
    assert.equal(mediaJson.ThemeSongsResult.Items.length, 0);
    assert.equal(mediaJson.ThemeVideosResult.Items.length, 1);
    assert.equal(mediaJson.ThemeVideosResult.Items[0].Id, 'native-video');

    h.getApi().destroy();
});

test('PascalCase API payload from Jellyfin MVC still renders floating widget and plays theme', async () => {
    const h = createHarness({
        initialHash: '#/details?id=08733df2b7d5611dd9e6cc24375e4d50&context=tvshows',
        fetchHandler: async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                ItemId: '08733df2b7d5611dd9e6cc24375e4d50',
                OwnerId: '08733df2b7d5611dd9e6cc24375e4d50',
                OwnerName: '86－不存在的戰區－',
                OwnerType: 'Series',
                HasOwnerImage: true,
                OwnerImageTag: '8dc7125b8ded518',
                Tracks: [
                    {
                        Id: '5ee2ae5fd9d19177120c4b596e8808d5',
                        Name: '86-ED1-NCBD1080__30',
                        DurationSeconds: 88.08,
                        Container: 'mp3',
                        MimeType: 'audio/mpeg',
                        BrowserPlayable: true,
                        TrackIndex: 0
                    },
                    {
                        Id: '744ace3127b13abe67956c2cf1dec421',
                        Name: '86-OP1-NCBD1080__30',
                        DurationSeconds: 90.12,
                        Container: 'wma',
                        MimeType: 'audio/x-ms-wma',
                        BrowserPlayable: false,
                        TrackIndex: 1
                    }
                ]
            })
        })
    });

    await flushMicrotasks();

    const audio = h.getAudio();
    const widget = h.getWidget();
    assert.equal(widget.classList.contains('jf-tc-visible'), true);
    assert.equal(widget.classList.contains('jf-tc-playing'), true);
    assert.equal(audio.paused, false);
    assert.match(audio.src, /\/ThemeControl\/Stream\/5ee2ae5fd9d19177120c4b596e8808d5\?ApiKey=tok-abc$/);
    assert.equal(widget.querySelector('.jf-tc-track-title').textContent, '86-ED1-NCBD1080__30');
    assert.equal(widget.querySelector('.jf-tc-owner-name').textContent, '86－不存在的戰區－');
    assert.equal(widget.querySelector('.jf-tc-track-badge').textContent, '1 / 2');
    assert.equal(widget.querySelector('.jf-tc-art-img').hidden, false);
    assert.match(widget.querySelector('.jf-tc-art-img').src, /\/Items\/08733df2b7d5611dd9e6cc24375e4d50\/Images\/Primary\?maxWidth=96&tag=8dc7125b8ded518/);

    // Next track has BrowserPlayable: false -> must respect boolean false and use transcoding fallback
    widget.querySelector('.jf-tc-btn-next').click();
    assert.equal(widget.querySelector('.jf-tc-track-title').textContent, '86-OP1-NCBD1080__30');
    assert.match(audio.src, /\/Audio\/744ace3127b13abe67956c2cf1dec421\/universal\?/);

    h.getApi().destroy();
});

test('XMLHttpRequest native ThemeSongs and ThemeMedia requests are suppressed while preserving ThemeVideosResult and unrelated XHRs', async () => {
    const h = createHarness({
        initialHash: '#/home',
        xhrHandler: (_method, url) => {
            if (String(url).includes('/ThemeMedia')) {
                return {
                    status: 200,
                    statusText: 'OK',
                    body: {
                        ThemeSongsResult: { Items: [{ Id: 'native-song-1' }, { Id: 'native-song-2' }], TotalRecordCount: 2, OwnerId: 'series-86' },
                        ThemeVideosResult: { Items: [{ Id: 'native-video-1' }], TotalRecordCount: 1, OwnerId: 'series-86' },
                        SoundtrackSongsResult: { Items: [], TotalRecordCount: 0 }
                    }
                };
            }
            if (String(url).includes('/Users/Me')) {
                return { status: 200, statusText: 'OK', body: { Name: 'Guest' } };
            }
            return { status: 200, statusText: 'OK', body: {} };
        }
    });

    // 1. XHR /ThemeSongs (text responseType) short-circuits without hitting network
    const songsTextXhr = new h.window.XMLHttpRequest();
    let songsTextLoaded = false;
    songsTextXhr.onload = () => { songsTextLoaded = true; };
    songsTextXhr.open('GET', '/Items/series-86/ThemeSongs?inheritFromParent=true');
    songsTextXhr.send();
    await flushMicrotasks();
    assert.equal(songsTextLoaded, true);
    assert.equal(songsTextXhr.status, 200);
    assert.equal(JSON.parse(songsTextXhr.responseText).Items.length, 0);
    assert.equal(h.xhrCalls.length, 0, 'ThemeSongs XHR should be short-circuited');

    // 2. XHR /ThemeSongs (json responseType)
    const songsJsonXhr = new h.window.XMLHttpRequest();
    songsJsonXhr.responseType = 'json';
    songsJsonXhr.open('GET', '/Items/series-86/ThemeSongs?inheritFromParent=true');
    songsJsonXhr.send();
    await flushMicrotasks();
    assert.equal(songsJsonXhr.status, 200);
    assert.equal(songsJsonXhr.response.Items.length, 0);
    assert.equal(songsJsonXhr.response.TotalRecordCount, 0);

    // 3. XHR /ThemeMedia (text responseType) strips ThemeSongsResult and preserves ThemeVideosResult
    const mediaTextXhr = new h.window.XMLHttpRequest();
    mediaTextXhr.open('GET', '/Items/series-86/ThemeMedia?userId=u1&inheritFromParent=true');
    mediaTextXhr.send();
    const mediaTextData = JSON.parse(mediaTextXhr.responseText);
    assert.equal(mediaTextData.ThemeSongsResult.Items.length, 0);
    assert.equal(mediaTextData.ThemeSongsResult.OwnerId, 'series-86');
    assert.equal(mediaTextData.ThemeVideosResult.Items.length, 1);
    assert.equal(mediaTextData.ThemeVideosResult.Items[0].Id, 'native-video-1');

    // 4. XHR /ThemeMedia (json responseType) strips ThemeSongsResult and preserves ThemeVideosResult
    const mediaJsonXhr = new h.window.XMLHttpRequest();
    mediaJsonXhr.responseType = 'json';
    mediaJsonXhr.open('GET', '/Items/series-86/ThemeMedia?userId=u1&inheritFromParent=true');
    mediaJsonXhr.send();
    assert.equal(mediaJsonXhr.response.ThemeSongsResult.Items.length, 0);
    assert.equal(mediaJsonXhr.response.ThemeVideosResult.Items.length, 1);
    assert.equal(mediaJsonXhr.response.ThemeVideosResult.Items[0].Id, 'native-video-1');

    // 5. Unrelated XHR passes through completely untouched
    const userXhr = new h.window.XMLHttpRequest();
    userXhr.open('GET', '/Users/Me');
    userXhr.send();
    assert.equal(JSON.parse(userXhr.responseText).Name, 'Guest');

    h.getApi().destroy();
});
