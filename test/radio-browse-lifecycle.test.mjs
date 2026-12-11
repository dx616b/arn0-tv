import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/settings-music-pickers.js', import.meta.url), 'utf8');
function functionSource(name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    return source.slice(start, end);
}
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup() {
    const views = {};
    const toasts = [];
    const ctx = vm.createContext({
        browserRequest: 0, registered: false, document: { hidden: false, addEventListener() {} },
        UI: { current: () => 'music-pick', busy: promise => promise,
            toast: text => toasts.push(text), register: (name, view) => { views[name] = view; } },
        $: () => ({}), pickHints() {}, clearFocusPlay() {}, clearHold() {}
    });
    ctx.window = ctx;
    for (const name of ['browserLoad', 'register']) vm.runInContext(functionSource(name), ctx);
    ctx.register();
    return { ctx, views, toasts };
}

test('leaving and returning to a picker invalidates its outstanding directory response', async () => {
    const { ctx, views } = setup();
    let complete;
    let opened = false;
    ctx.browserLoad(new Promise(resolve => { complete = resolve; }), () => { opened = true; });
    views['music-pick'].onLeave();
    complete({});
    await flush();
    assert.equal(opened, false);
});

test('UI view transitions invoke onLeave once, including overlays but not refreshes', () => {
    const uiSource = readFileSync(new URL('../src/js/ui.js', import.meta.url), 'utf8');
    const start = uiSource.indexOf('    function show(');
    const end = uiSource.indexOf('\n    }', start) + '\n    }'.length;
    let left = 0;
    const ctx = vm.createContext({
        views: { picker: { onLeave() { left++; } }, rename: { overlay: true } },
        current: 'picker', updateCornerClock() {}, renderHints() {}, refresh() {}
    });
    vm.runInContext(uiSource.slice(start, end), ctx);
    ctx.show('picker');
    assert.equal(left, 0);
    ctx.show('rename');
    assert.equal(left, 1);
    assert.equal(ctx.views.rename.from, 'picker');
});

test('hidden applications do not open directory results or show network-error toasts', async () => {
    const { ctx, toasts } = setup();
    ctx.document.hidden = true;
    let opened = false;
    ctx.browserLoad(Promise.resolve({}), () => { opened = true; });
    await flush();
    ctx.browserLoad(Promise.reject(new Error('offline')), () => {});
    await flush();
    assert.equal(opened, false);
    assert.deepEqual(toasts, []);
});

test('view transitions can keep the outgoing screen mounted for a crossfade', () => {
    const uiSource = readFileSync(new URL('../src/js/ui.js', import.meta.url), 'utf8');
    const start = uiSource.indexOf('    function show(');
    const end = uiSource.indexOf('\n    }', start) + '\n    }'.length;
    function view() {
        const classes = new Set(['hidden']);
        return {
            el: { classList: {
                toggle(name, on) { if (on) classes.add(name); else classes.delete(name); },
                contains: name => classes.has(name)
            } }
        };
    }
    const views = { home: view(), screensaver: view(), settings: view() };
    const ctx = vm.createContext({ views, current: 'home', updateCornerClock() {}, renderHints() {}, refresh() {} });
    vm.runInContext(uiSource.slice(start, end), ctx);
    ctx.show('screensaver', { keepVisible: 'home' });
    assert.equal(views.home.el.classList.contains('hidden'), false);
    assert.equal(views.screensaver.el.classList.contains('hidden'), false);
    assert.equal(views.settings.el.classList.contains('hidden'), true);
    ctx.show('home', { back: true, keepVisible: 'screensaver' });
    assert.equal(views.home.el.classList.contains('hidden'), false);
    assert.equal(views.screensaver.el.classList.contains('hidden'), false);
    assert.equal(views.settings.el.classList.contains('hidden'), true);
});

test('Show stations snapshots all selected tags without changing them or using name search', () => {
    const queries = [];
    const ctx = vm.createContext({
        RadioBrowser: { selectedTags: () => ['jazz', 'ambient'] },
        browserStations(...args) { queries.push(args); }
    });
    vm.runInContext(functionSource('showBrowserTagStations'), ctx);
    ctx.showBrowserTagStations();
    assert.deepEqual(JSON.parse(JSON.stringify(queries[0])), [
        { tags: ['jazz', 'ambient'] }, 'Tags: jazz + ambient', 0, false
    ]);
});

test('Radio Browser exposes Popular, Genres, Countries, Tags, Search and Recently browsed in order', () => {
    let rows;
    const ctx = vm.createContext({ browserOptions: {}, browserRequest: 0,
        openBrowserPick(title, entries) { rows = entries; } });
    vm.runInContext(functionSource('pickRadioBrowser'), ctx);
    ctx.pickRadioBrowser();
    assert.deepEqual(Array.from(rows, row => row.label), ['Popular', 'Genres', 'Countries', 'Tags', 'Search', 'Recently browsed']);
});

test('Genres opens the directory tag catalogue and an exact-tag station list without changing saved tags', async () => {
    let title;
    let rows;
    let requestedKind;
    const queries = [];
    const ctx = vm.createContext({
        RadioBrowser: { PAGE_SIZE: 50, categories: kind => {
            requestedKind = kind;
            return Promise.resolve({ entries: [{ name: 'jazz', count: 100 }], offset: 0, hasMore: false });
        }, setTags() { assert.fail('genre browsing must not alter saved filters'); } },
        browserLoad: (promise, done) => promise.then(done),
        browserOptions: {}, cap: text => text[0].toUpperCase() + text.slice(1),
        openBrowserPick(value, entries) { title = value; rows = entries; },
        browserStations(...args) { queries.push(args); }
    });
    vm.runInContext(functionSource('browserCategories'), ctx);
    ctx.browserCategories('tags', 0, false);
    await flush();
    assert.equal(requestedKind, 'tags');
    assert.equal(title, 'Radio Browser · Genres');
    assert.equal(rows[0].label, 'Jazz');
    rows[0].run();
    assert.deepEqual(JSON.parse(JSON.stringify(queries[0])), [{ tag: 'jazz' }, 'jazz', 0, false]);
});

test('only the latest directory request is allowed to replace a list', async () => {
    const { ctx } = setup();
    let first;
    let second;
    const opened = [];
    ctx.browserLoad(new Promise(resolve => { first = resolve; }), () => opened.push('first'));
    ctx.browserLoad(new Promise(resolve => { second = resolve; }), () => opened.push('second'));
    second({}); first({});
    await flush();
    assert.deepEqual(opened, ['second']);
});
