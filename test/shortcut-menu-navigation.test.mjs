import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const uiSource = readFileSync(new URL('../src/js/ui.js', import.meta.url), 'utf8');
const homeSource = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
function fn(source, name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    return source.slice(start, end);
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('stay-open actions run without dismissing the menu; ordinary menu actions still close', () => {
    let menu;
    let ran = 0;
    const shown = [];
    const ctx = vm.createContext({ $: () => ({}), register: (name, def) => { menu = def; },
        views: { menu: { from: 'home' } }, document: { hidden: false, addEventListener() {} }, window: { addEventListener() {} },
        navigationRepeat: { stop() {}, keyup() {} }, onKey() {}, onKeyUp() {},
        show: (...args) => shown.push(args) });
    vm.runInContext(fn(uiSource, 'init'), ctx);
    ctx.init();
    menu.activate({ stayOpen: true, run: () => { ran++; } });
    assert.equal(ran, 1);
    assert.equal(shown.length, 0);
    menu.activate({ run: () => { ran++; } });
    assert.equal(shown[0][0], 'home');
    assert.equal(ran, 2);
});

test('shared playlist pop-ups can return to their screensaver parent on Back', () => {
    let menu;
    let returned = 0;
    const shown = [];
    const ctx = vm.createContext({ $: () => ({}), register: (name, def) => { menu = def; },
        views: { menu: { from: 'screensaver' } }, document: { hidden: false, addEventListener() {} }, window: { addEventListener() {} },
        navigationRepeat: { stop() {}, keyup() {} }, onKey() {}, onKeyUp() {},
        menuBack: null, menuCancel: () => returned++, show: name => shown.push(name) });
    vm.runInContext(fn(uiSource, 'init'), ctx);
    ctx.init();
    assert.equal(menu.onBack(), true);
    assert.deepEqual(shown, ['screensaver']);
    assert.equal(returned, 1);
    assert.equal(menu.onBack(), false);
});

test('nested overlay redraws and Back preserve the original Home parent', () => {
    const ctx = vm.createContext({ current: 'menu', menuRevision: 0,
        views: { menu: { overlay: true, from: 'home' }, home: {}, rename: { overlay: true } },
        updateCornerClock() {}, renderHints() {}, refresh() {} });
    vm.runInContext(fn(uiSource, 'show'), ctx);
    ctx.show('menu');
    assert.equal(ctx.views.menu.from, 'home');
    ctx.show('rename');
    ctx.show('menu', { back: true });
    assert.equal(ctx.views.menu.from, 'home');
    assert.equal(ctx.menuRevision, 1);
});

test('an empty stay-open submenu only shows a message and does not replace the active menu', () => {
    const toasts = [];
    const ctx = vm.createContext({ toast: text => toasts.push(text), menuBack: 'parent', menuRevision: 8 });
    vm.runInContext(fn(uiSource, 'menu'), ctx);
    ctx.menu('Empty submenu', [], { stayOpen: true });
    assert.deepEqual(toasts, ['No entries available']);
    assert.equal(ctx.menuBack, 'parent');
    assert.equal(ctx.menuRevision, 8);
});

test('empty USB picker reports no drives without opening or closing a view', () => {
    const toasts = [];
    const ctx = vm.createContext({ USB: { drives: () => [] },
        UI: { toast: text => toasts.push(text), menu() { assert.fail('keep the parent menu'); } } });
    ctx.window = ctx;
    vm.runInContext(fn(homeSource, 'pickUsbSlot'), ctx);
    ctx.pickUsbSlot(() => assert.fail('no drive can be selected'), { stayOpen: true });
    assert.match(toasts[0], /No USB drives/);
});

const pickerSource = readFileSync(new URL('../src/js/radio-picker.js', import.meta.url), 'utf8');

function picker(extra) {
    const menus = [];
    const toasts = [];
    const ctx = vm.createContext(Object.assign({
        UI: { toast: text => toasts.push(text), menu: (title, rows, opts) => menus.push({ title, rows, opts }),
            current: () => 'menu', menuVersion: () => 1, busy: promise => promise },
        document: { hidden: false },
        Music: { radioStations: () => [], customStations: () => [] },
        SettingsMusicPickers: { favs: () => [] }
    }, extra));
    ctx.window = ctx;
    vm.runInContext(pickerSource, ctx);
    return { ctx, menus, toasts };
}

test('saved radio favourites can be pinned with stream snapshots, while retired entries remain unavailable', () => {
    const picked = [];
    const station = { id: 'rb:test', title: 'Saved jazz', urls: ['https://radio.example/live'] };
    const f = picker({
        SettingsMusicPickers: { favs: () => [
            { type: 'station', id: station.id, title: station.title },
            { type: 'soma', id: 'groovesalad', title: 'Groove Salad' },
            { type: 'station', id: 'rrdeep', title: 'Retired station' },
            { type: 'playlist', id: 'library', title: 'Library playlist' }
        ] },
        Music: { radioStations: () => [station], customStations: () => [] }
    });
    f.ctx.RadioPicker.open({ add: true, onSelect: entry => picked.push(entry) });
    f.menus[0].rows.find(r => r.label === 'Favourites').run();
    const rows = f.menus[1].rows;
    assert.equal(f.menus[1].title, 'Add favourite radio shortcut');
    assert.equal(rows.length, 3);
    rows[0].run(); rows[1].run(); rows[2].run();
    assert.equal(picked[0].station, station);
    assert.equal(picked[0].type, 'radio');
    assert.equal(picked[1].type, 'soma');
    assert.equal(picked.length, 2);
    assert.match(rows[2].label, /⚠/);
    assert.match(f.toasts[0], /no longer available/);
});

test('an empty favourites shortcut list shows a message without replacing the parent menu', () => {
    const f = picker({});
    f.ctx.RadioPicker.open({ add: true });
    f.menus[0].rows.find(r => r.label === 'Favourites').run();
    assert.equal(f.menus.length, 1, 'the parent menu stays');
    assert.match(f.toasts[0], /No favourite stations/);
});

test('async empty results and failures are handled without leaving their parent menu', async () => {
    let current = 'menu';
    const ctx = vm.createContext({ quickMenuBusy: false, document: { hidden: false },
        UI: { current: () => current, menuVersion: () => 1, busy: promise => promise } });
    vm.runInContext(fn(homeSource, 'quickAsyncStep'), ctx);
    const results = [];
    ctx.quickAsyncStep(Promise.resolve([]), (value, failed) => results.push({ value, failed }));
    await flush();
    assert.equal(current, 'menu');
    assert.deepEqual(results[0], { value: [], failed: false });
    ctx.quickAsyncStep(Promise.reject(new Error('offline')), (value, failed) => results.push({ value, failed }));
    await flush();
    assert.equal(current, 'menu');
    assert.deepEqual(results[1], { value: null, failed: true });
});

test('late async directory replies do not reopen submenus after the user goes Back or chooses elsewhere', async () => {
    for (const leaveView of [true, false]) {
        let current = 'menu';
        let revision = 1;
        let complete;
        let opened = false;
        const ctx = vm.createContext({ quickMenuBusy: false, document: { hidden: false },
            UI: { current: () => current, menuVersion: () => revision, busy: promise => promise } });
        vm.runInContext(fn(homeSource, 'quickAsyncStep'), ctx);
        ctx.quickAsyncStep(new Promise(resolve => { complete = resolve; }), () => { opened = true; });
        if (leaveView) current = 'home';
        revision++;
        complete([]);
        await flush();
        assert.equal(opened, false);
        assert.equal(ctx.quickMenuBusy, false);
    }
});
