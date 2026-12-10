import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const saver = readFileSync(new URL('../src/js/screensaver.js', import.meta.url), 'utf8');
const pickerSource = readFileSync(new URL('../src/js/radio-picker.js', import.meta.url), 'utf8');
const home = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
function fn(source, name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n    }', start) + '\n    }'.length);
}

function saverSetup({ headerVisible = true } = {}) {
    const calls = [];
    const toasts = [];
    const box = { style: { display: '' } };
    const music = { enabled: false };
    const ctx = vm.createContext({
        saverMenuRevision: 0, menuTimer: 77, clearTimeout: id => calls.push('clear ' + id),
        $: id => (id === 'ss-menu' ? box : null),
        Music: { headerVisible: () => headerVisible },
        Prefs: { get: () => ({ music }), save: () => calls.push('save') },
        UI: { toast: t => toasts.push(t) },
        returnFromPlaylistPopup: () => {},
        RadioPicker: { open: opts => { ctx.opts = opts; }, play: entry => calls.push('play ' + entry.id) }
    });
    ctx.window = ctx;
    vm.runInContext(fn(saver, 'openStationPicker'), ctx);
    return { ctx, calls, toasts, box, music };
}

test('the saver music menu has a list per source, each opening its stations, and the Next setting in its own row', () => {
    const calls = [];
    const ctx = vm.createContext({
        Prefs: { get: () => ({ music: { source: 'radio' } }) },
        Music: { currentRadioNav: () => 'somafm', isRadio: () => false,
            radioNavOptions: () => [{ nav: 'all', label: 'All radio sources' }, { nav: 'somafm', label: 'SomaFM' }] },
        openStationPicker: start => calls.push(start), openNextMenu: () => calls.push('next'), openPlaylistMenu() {},
        backRow: () => ({ label: 'Back' }), favouriteRow: () => ({})
    });
    vm.runInContext(fn(saver, 'musicRows'), ctx);
    const rows = ctx.musicRows();
    assert.deepEqual([...rows.slice(0, 5).map(r => r.label)], ['Radio Browser', 'SomaFM', 'Favourites', 'Your list', 'Next plays: SomaFM']);
    assert.ok(rows.slice(0, 5).every(r => r.sub), 'all of them open a sub-menu');
    rows.slice(0, 5).forEach(r => r.run());
    assert.deepEqual(calls, ['browser', 'soma', 'favourites', 'list', 'next']);
    assert.doesNotMatch(fn(saver, 'musicRows'), /Choose radio station/);
});

test('the Next plays menu keeps the old source choice, with the current one marked', () => {
    const picked = [];
    const ctx = vm.createContext({
        Prefs: { get: () => ({ music: { source: 'radio' } }) },
        Music: { currentRadioNav: () => 'somafm', selectRadioNav: n => picked.push(n),
            radioNavOptions: () => [{ nav: 'all', label: 'All radio sources' }, { nav: 'somafm', label: 'SomaFM' }] },
        backRow: () => ({ label: 'Back' })
    });
    vm.runInContext(fn(saver, 'nextRows'), ctx);
    const rows = ctx.nextRows();
    assert.deepEqual([...rows.map(r => r.label)], ['   All radio sources', '● SomaFM', 'Back']);
    rows[0].run();
    assert.deepEqual(picked, ['all']);
});

test('opening it hides the saver menu, stops its idle timer, and uses the shared Back handlers', () => {
    const f = saverSetup();
    f.ctx.openStationPicker();
    assert.equal(f.box.style.display, 'none');
    assert.ok(f.calls.includes('clear 77'));
    assert.equal(f.ctx.menuTimer, null);
    assert.equal(f.ctx.saverMenuRevision, 1);
    assert.equal(f.ctx.opts.onBack, f.ctx.returnFromPlaylistPopup);
    assert.equal(f.ctx.opts.onCancel, f.ctx.returnFromPlaylistPopup);
    assert.equal(f.ctx.opts.add, undefined, 'plain station picker wording, not "Add"');
    assert.equal(f.ctx.opts.start, undefined);
    const direct = saverSetup();
    direct.ctx.openStationPicker('browser');
    assert.equal(direct.ctx.opts.start, 'browser', 'a source row opens its own list');
});

test('choosing a station plays it, and turns music on if it was off', () => {
    const f = saverSetup();
    f.ctx.openStationPicker();
    f.ctx.opts.onSelect({ type: 'radio', id: 'rrdeep', label: 'Deep' });
    assert.equal(f.music.enabled, true);
    assert.deepEqual(f.calls.filter(c => /play|save/.test(c)), ['save', 'play rrdeep']);
});

test('without Music in the Home header it explains and opens nothing', () => {
    const f = saverSetup({ headerVisible: false });
    f.ctx.openStationPicker();
    assert.equal(f.ctx.opts, undefined);
    assert.match(f.toasts[0], /Top Home layout/);
    assert.equal(f.box.style.display, '', 'the saver menu stays');
});

function picker(extra) {
    const menus = [];
    const ctx = vm.createContext(Object.assign({
        UI: { toast() {}, menu: (title, rows, opts) => menus.push({ title, rows, opts }), current: () => 'menu', menuVersion: () => 1, busy: p => p },
        document: { hidden: false },
        Music: { radioStations: () => [], customStations: () => [] },
        SettingsMusicPickers: { favs: () => [] }
    }, extra));
    ctx.window = ctx;
    vm.runInContext(pickerSource, ctx);
    return { ctx, menus };
}

test('the picker reads as a station picker for the saver and as "Add" for Quick picks, with the same four entries', () => {
    const play = picker({});
    play.ctx.RadioPicker.open({ onBack: () => {}, onCancel: () => {} });
    assert.equal(play.menus[0].title, 'Radio station');
    assert.deepEqual([...play.menus[0].rows.map(r => r.label)], ['Radio Browser', 'SomaFM', 'Favourites', 'Your list']);
    assert.equal(typeof play.menus[0].opts.onBack, 'function');
    assert.equal(typeof play.menus[0].opts.onCancel, 'function');
    const add = picker({});
    add.ctx.RadioPicker.open({ add: true });
    assert.equal(add.menus[0].title, 'Add radio shortcut');
    assert.deepEqual([...add.menus[0].rows.map(r => r.label)], ['Radio Browser', 'SomaFM', 'Favourites', 'Your list']);
});

test('the Your list entries and the Radio Browser pick reach onSelect in the shape a Quick pick stores', () => {
    const picked = [];
    let browserOpts = null;
    const f = picker({
        Music: { radioStations: () => [], customStations: () => [{ id: 'custom:a', title: 'A' }, { id: 'custom:b', title: 'B' }] },
        SettingsMusicPickers: { favs: () => [], pickRadioBrowser: o => { browserOpts = o; } }
    });
    f.ctx.RadioPicker.open({ onSelect: e => picked.push(e), onBack: () => {} });
    f.menus[0].rows[0].run();
    assert.equal(browserOpts.overlay, true);
    browserOpts.onSelect({ id: 'rb:1', title: 'Jazz' });
    f.menus[0].rows[3].run();
    const rows = f.menus[1].rows;
    assert.equal(f.menus[1].title, 'Your list');
    rows[0].run(); rows[1].run();
    assert.deepEqual(JSON.parse(JSON.stringify(picked)), [
        { type: 'radio', id: 'rb:1', label: 'Jazz', station: { id: 'rb:1', title: 'Jazz' } },
        { type: 'radio-list', id: 'yourlist', label: 'Your list' },
        { type: 'radio', id: 'custom:a', label: 'A' }
    ]);
});

test('play() starts a station, a SomaFM channel or Your list the way a Quick pick does', () => {
    const calls = [];
    const f = picker({
        Prefs: { get: () => ({ music: { radioId: 'custom:b' } }) },
        Music: { radioStations: () => [{ id: 'rrdeep' }], customStations: () => [{ id: 'custom:a' }, { id: 'custom:b' }],
            setRadio: (id, play) => calls.push(['radio', id, play]), setRadioNav: m => calls.push(['nav', m]) }
    });
    f.ctx.RadioPicker.play({ type: 'radio', id: 'rrdeep' });
    f.ctx.RadioPicker.play({ type: 'radio-list', id: 'yourlist' });
    f.ctx.RadioPicker.play({ type: 'radio', id: 'gone' });
    assert.deepEqual(calls, [['radio', 'rrdeep', true], ['nav', 'list'], ['radio', 'custom:b', true]]);
});

test('Home\'s Add radio shortcut uses the shared picker, and the module is loaded before both users', () => {
    assert.match(home, /RadioPicker\.open\(\{ add: true, onBack: quickPickerRoot, onSelect: addQuickPick \}\);/);
    assert.match(home, /pick\.type === 'radio' \|\| pick\.type === 'soma' \|\| pick\.type === 'radio-list'\) \{\s*RadioPicker\.play\(pick\);/);
    assert.doesNotMatch(home, /openQuickRadioGenres|openQuickYourList|playQuickSoma/, 'no second copy in home.js');
    const scripts = [...html.matchAll(/<script src="(js\/[^"]+)"/g)].map(m => m[1]);
    assert.ok(scripts.indexOf('js/radio-picker.js') < scripts.indexOf('js/home.js'));
    assert.ok(scripts.indexOf('js/radio-picker.js') < scripts.indexOf('js/screensaver.js'));
});

test('with start, the picker opens that list directly and Back returns to the caller, not to its own first menu', () => {
    let backs = 0;
    let browserOpts = null;
    const f = picker({
        Music: { radioStations: () => [], customStations: () => [{ id: 'custom:a', title: 'A' }] },
        SettingsMusicPickers: { favs: () => [{ type: 'soma', id: 'x', title: 'X' }], pickRadioBrowser: o => { browserOpts = o; } }
    });
    f.ctx.RadioPicker.open({ start: 'browser', onBack: () => backs++ });
    assert.equal(f.menus.length, 0, 'no intermediate menu');
    assert.equal(browserOpts.overlay, true);
    browserOpts.onBack();
    assert.equal(backs, 1);
    f.ctx.RadioPicker.open({ start: 'list', onBack: () => backs++ });
    assert.equal(f.menus[0].title, 'Your list');
    f.menus[0].opts.onBack();
    f.ctx.RadioPicker.open({ start: 'favourites', onBack: () => backs++ });
    assert.equal(f.menus[1].title, 'Favourite stations');
    f.menus[1].opts.onBack();
    assert.equal(backs, 3);
    // without start nothing changes: the four-entry menu first
    const g = picker({});
    g.ctx.RadioPicker.open({ onBack: () => {} });
    assert.equal(g.menus[0].title, 'Radio station');
});
