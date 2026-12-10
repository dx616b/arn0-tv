import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/settings-music-pickers.js', import.meta.url), 'utf8');
function fn(name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    return source.slice(start, end);
}
function setup(overlay = true) {
    const menus = [];
    const pages = [];
    const toasts = [];
    let focused = null;
    let parentOpened = false;
    const ctx = vm.createContext({ browserOptions: { overlay, onSelect() {}, onBack() { parentOpened = true; } },
        browserOverlayCurrent: null, browserOverlayStack: [], browserRequest: 0,
        document: { querySelector: () => focused },
        UI: { menu: (title, rows, opts) => menus.push({ title, rows, opts }), toast: text => toasts.push(text) },
        openMusicPick: (...args) => pages.push(args) });
    for (const name of ['browserUsesOverlay', 'renderBrowserOverlay', 'openBrowserPick']) vm.runInContext(fn(name), ctx);
    return { ctx, menus, pages, toasts, focus: id => { focused = { _item: { id } }; }, parent: () => parentOpened };
}

test('Radio Browser shortcut browsing uses pop-ups and preserves parent focus on Back', () => {
    const f = setup();
    f.ctx.openBrowserPick('Radio Browser', [{ id: 'genres', label: 'Genres', chevron: true }]);
    f.focus('genres');
    f.ctx.openBrowserPick('Radio Browser · Genres', [{ id: 'jazz', label: 'Jazz' }], { push: true });
    assert.equal(f.pages.length, 0);
    assert.equal(f.menus[1].opts.stayOpen, true);
    assert.equal(f.menus[1].title, 'Radio Browser · Genres');
    f.menus[1].opts.onBack();
    assert.equal(f.menus[2].title, 'Radio Browser');
    assert.equal(f.menus[2].rows[0].current, true);
    f.menus[2].opts.onBack();
    assert.equal(f.parent(), true);
});

test('empty shortcut submenus keep the previous pop-up and stack intact', () => {
    const f = setup();
    f.ctx.openBrowserPick('Radio Browser', [{ id: 'countries', label: 'Countries' }]);
    f.ctx.openBrowserPick('Countries', [], { push: true });
    assert.equal(f.menus.length, 1);
    assert.equal(f.ctx.browserOverlayStack.length, 0);
    assert.equal(f.ctx.browserOverlayCurrent.title, 'Radio Browser');
    assert.deepEqual(f.toasts, ['No entries available']);
});

test('Settings Radio Browser continues to use its full-page picker', () => {
    const f = setup(false);
    f.ctx.openBrowserPick('Radio Browser', [{ label: 'Popular' }]);
    assert.equal(f.menus.length, 0);
    assert.equal(f.pages[0][0], 'Radio Browser');
});

test('a late pop-up request cannot replace a different menu after navigation', async () => {
    let revision = 1;
    let complete;
    let opened = false;
    const ctx = vm.createContext({ browserRequest: 0, document: { hidden: false },
        UI: { current: () => 'menu', menuVersion: () => revision, busy: promise => promise, toast() {} } });
    vm.runInContext(fn('browserLoad'), ctx);
    ctx.browserLoad(new Promise(resolve => { complete = resolve; }), () => { opened = true; });
    revision++;
    complete({});
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(opened, false);
});
