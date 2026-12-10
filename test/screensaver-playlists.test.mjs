import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/screensaver.js', import.meta.url), 'utf8');
function fn(name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    return source.slice(start, end);
}
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup(result = [], configured = true) {
    const toasts = [];
    const selected = [];
    let requests = 0;
    const music = { source: 'radio', enabled: false, playing: false };
    const ctx = vm.createContext({ open: true, menuOpen: true, saverMenuRevision: 0, saverPlaylists: [],
        document: { hidden: false },
        Subsonic: { configured: () => configured, getPlaylists: () => { requests++; return typeof result === 'function' ? result() : Promise.resolve(result); } },
        Prefs: { get: () => ({ music }), save() {} },
        Music: { currentRadioNav: () => 'all', radioNavOptions: () => [], isRadio: () => false,
            headerVisible: () => true, setSource: (...args) => selected.push(args), play() {} },
        UI: { busy: promise => promise, toast: text => toasts.push(text) },
        backRow: () => ({ label: 'Back' }),
        renderPlaylistPopup: () => { ctx.entered = true; ctx.rows = ctx.playlistRows(); } });
    ctx.window = ctx;
    ctx.openStationPicker = () => {};
    ctx.openNextMenu = () => {};
    for (const name of ['musicRows', 'playlistRows', 'openPlaylistMenu']) vm.runInContext(fn(name), ctx);
    return { ctx, music, toasts, selected, requests: () => requests };
}

test('screensaver Music always offers Playlists without requiring a previously selected playlist', () => {
    const f = setup();
    const row = f.ctx.musicRows().find(item => item.label === 'Navidrome · Playlists');
    assert.ok(row);
    assert.equal(row.sub, true);
    assert.equal(f.requests(), 0);
});

test('playlists load on demand and choosing one configures playback in place', async () => {
    const f = setup([{ id: 'list1', name: 'Evening' }]);
    f.ctx.openPlaylistMenu();await flush();
    assert.equal(f.requests(), 1);
    assert.equal(f.ctx.rows[0].label, 'Evening');
    f.ctx.rows[0].run();
    assert.equal(f.music.enabled, true);assert.equal(f.music.playing, true);
    assert.equal(f.selected[0][0], 'playlist');
    assert.equal(f.selected[0][1].id, 'list1');
    assert.equal(f.ctx.menuOpen, true);
});

test('missing configuration, empty lists and failures keep the current screensaver menu open', async () => {
    for (const f of [setup([], false), setup([]), setup(() => Promise.reject(new Error('offline')))]) {
        f.ctx.openPlaylistMenu();await flush();
        assert.equal(f.ctx.entered, undefined);
        assert.equal(f.ctx.menuOpen, true);
        assert.equal(f.toasts.length, 1);
    }
});

test('screensaver playlists use the shared stay-open pop-up and return callbacks, not native scrolling', () => {
    let popup;
    const ctx = vm.createContext({ open: true, menuOpen: true, menuTimer: null,
        clearTimeout() {}, $: () => ({ style: {} }),
        playlistRows: () => [{ id: 'list1', label: 'Evening', value: '' }],
        UI: { menu(title, rows, options) { popup = { title, rows, options }; } },
        returnFromPlaylistPopup() {} });
    vm.runInContext(fn('renderPlaylistPopup'), ctx);
    ctx.renderPlaylistPopup();
    assert.equal(popup.title, 'Navidrome · Playlists');
    assert.equal(popup.options.stayOpen, true);
    assert.equal(popup.rows[0].kind, 'action');
    assert.equal(popup.options.onBack, ctx.returnFromPlaylistPopup);
    assert.equal(popup.options.onCancel, ctx.returnFromPlaylistPopup);
});

test('late playlist responses cannot replace a menu after Back or another navigation action', async () => {
    let complete;
    const f = setup(() => new Promise(resolve => { complete = resolve; }));
    f.ctx.openPlaylistMenu();
    f.ctx.saverMenuRevision++;
    complete([{ id: 'late', name: 'Late playlist' }]);await flush();
    assert.equal(f.ctx.entered, undefined);
});
