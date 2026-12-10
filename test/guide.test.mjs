import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/guide.js', import.meta.url), 'utf8');

function fakeEl(tag, cls, text) {
    const e = { tag, className: cls || '', textContent: text, children: [] };
    Object.defineProperty(e, 'innerHTML', { set: () => { e.children.length = 0; }, get: () => '' });
    e.appendChild = c => { e.children.push(c); return c; };
    e.classList = {
        add: n => { if (!e.className.split(' ').includes(n)) e.className = (e.className + ' ' + n).trim(); },
        remove: n => { e.className = e.className.split(' ').filter(x => x && x !== n).join(' '); },
        toggle: (n, on) => e.classList[on ? 'add' : 'remove'](n)
    };
    return e;
}

function setup({ stored = null } = {}) {
    const listeners = {};
    const timeouts = new Map();
    let nextId = 0;
    const store = {};
    if (stored) store['arn0.guide.v1'] = JSON.stringify(stored);
    const state = { view: 'home', rearranging: false, saver: false, shelf: 'consoles' };
    const prefs = { appearance: { a: 1 }, home: [], quickPicks: [], music: {}, wallpaper: {} };
    const toasts = [];
    const stage = { getBoundingClientRect: () => ({ top: 0, width: 1920 }), offsetWidth: 1920, offsetHeight: 1080 };
    const card = fakeEl('div', 'guide hidden');
    card.offsetHeight = 200;
    state.focusRect = null;
    const ctx = vm.createContext({
        document: { querySelector: () => (state.focusRect ? { getBoundingClientRect: () => state.focusRect } : null) },
        localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
        setTimeout: fn => { timeouts.set(++nextId, fn); return nextId; },
        clearTimeout: id => timeouts.delete(id),
        setInterval: () => ++nextId,
        clearInterval: () => {},
        UI: {
            KEY: { ENTER: 13 }, $: id => (id === 'stage' ? stage : card), el: fakeEl, toast: m => toasts.push(m),
            current: () => state.view, show: name => { state.view = name; },
            menu: (title, options, opts) => { state.menu = { title, options, opts }; state.view = 'menu'; }
        },
        Prefs: { get: () => prefs },
        Home: {
            isRearranging: () => state.rearranging, tvMode: () => false,
            shelfMode: () => state.shelf, setShelfMode: m => { state.shelf = m; }
        },
        Screensaver: { isOpen: () => state.saver, isMenuOpen: () => !!state.saverMenu, open: () => { state.saver = true; state.view = 'screensaver'; } }
    });
    ctx.window = ctx;
    ctx.addEventListener = (name, fn) => { listeners[name] = fn; };
    vm.runInContext(source, ctx);
    ctx.Guide.init();
    function key(code, extra = {}) {
        const e = { keyCode: code, repeat: false, prevented: false, stopped: false, target: {},
            preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra };
        listeners.keydown(e);
        return e;
    }
    function listenersUp(code) { listeners.keyup({ keyCode: code }); }
    function fireTimers() {
        const queued = [...timeouts.values()];
        timeouts.clear();
        queued.forEach(fn => fn());
    }
    function settle() {
        ctx.Guide.check();
        const queued = [...timeouts.values()];
        timeouts.clear();
        queued.forEach(fn => fn());
    }
    return { Guide: ctx.Guide, state, prefs, card, store, toasts, key, settle, listenersUp, fireTimers };
}

const ids = g => g.steps.map(s => s.id);
const stepIndex = (g, id) => ids(g).indexOf(id);
function goTo(f, id) {
    f.Guide.start(stepIndex(f.Guide, id));
    f.settle();
}
function stepText(f) { return f.card.children.map(c => c.textContent).filter(Boolean).join('|'); }

test('every step has a way to finish and ids are unique', () => {
    const { Guide } = setup();
    assert.equal(new Set(ids(Guide)).size, Guide.steps.length);
    for (const s of Guide.steps) assert.ok(s.info || s.watch || s.done, s.id);
});

test('first launch asks instead of starting; yes starts the tour', () => {
    const f = setup();
    f.Guide.maybeStart();
    assert.equal(f.Guide.isActive(), false, 'nothing changes before an answer');
    assert.equal(f.state.menu.title, 'Take a quick tour?');
    assert.deepEqual([...f.state.menu.options.map(o => o.label)], ['Start the tour', 'No thanks']);
    assert.equal(f.store['arn0.guide.v1'], undefined, 'no state saved until answered');
    f.state.view = 'home';
    f.state.menu.options[0].run();
    assert.equal(f.Guide.isActive(), true);
    assert.match(stepText(f), /Welcome to Arn0\+/);
});

test('No thanks and Back both decline for good, with a pointer to the replay', () => {
    for (const decline of [m => m.options[1].run(), m => m.opts.onCancel()]) {
        const f = setup();
        f.Guide.maybeStart();
        decline(f.state.menu);
        assert.equal(f.Guide.isActive(), false);
        assert.deepEqual(JSON.parse(f.store['arn0.guide.v1']), { done: true });
        assert.match(f.toasts[0], /How Arn0\+ works/);
        const later = setup({ stored: JSON.parse(f.store['arn0.guide.v1']) });
        later.Guide.maybeStart();
        assert.equal(later.state.menu, undefined, 'never asked again');
    }
});

test('the offer waits for Home, and finished or in-progress tours are not offered again', () => {
    const away = setup();
    away.state.view = 'settings';
    away.Guide.maybeStart();
    assert.equal(away.state.menu, undefined);
    assert.equal(away.store['arn0.guide.v1'], undefined, 'asked again next launch');

    const done = setup({ stored: { done: true } });
    done.Guide.maybeStart();
    assert.equal(done.state.menu, undefined);
    assert.equal(done.Guide.isActive(), false);

    const resume = setup({ stored: { step: 3 } });
    resume.Guide.maybeStart();
    assert.equal(resume.state.menu, undefined, 'already said yes: no second question');
    assert.equal(resume.Guide.isActive(), true);
    assert.match(stepText(resume), /Step 4 of/);
});

test('OK on an info step is consumed and advances once', () => {
    const f = setup();
    f.Guide.start(0);
    const e = f.key(13);
    assert.equal(e.prevented && e.stopped, true);
    assert.match(stepText(f), /Move around/);
    assert.deepEqual(JSON.parse(f.store['arn0.guide.v1']), { step: 1 });
});

test('Move around needs four arrow presses on Home; Settings step needs the Settings view', () => {
    const f = setup();
    goTo(f, 'move');
    for (const k of [37, 39, 40]) f.key(k);
    f.settle();
    assert.match(stepText(f), /Move around/);
    f.key(38);
    f.settle();
    f.settle(); // completion delay, then the next step
    assert.match(stepText(f), /Open Settings/);
    f.settle();
    assert.match(stepText(f), /Open Settings/);
    f.state.view = 'settings';
    f.settle();
    f.settle();
    assert.match(stepText(f), /built-in guide/);
});

test('Help step needs help opened and then a return to the Settings list', () => {
    const f = setup();
    goTo(f, 'help');
    f.state.view = 'settings';
    f.settle();
    assert.match(stepText(f), /built-in guide/);
    f.state.view = 'help-detail';
    f.settle();
    f.state.view = 'settings';
    f.settle();
    f.settle();
    assert.match(stepText(f), /Change a setting/);
});

test('pref-driven steps finish only when their own pref changes', () => {
    const f = setup();
    goTo(f, 'change');
    f.prefs.wallpaper.mode = 'off';
    f.settle();
    assert.match(stepText(f), /Change a setting/);
    f.prefs.appearance.a = 2;
    f.settle();
    f.settle();
    assert.match(stepText(f), /Pick up a tile/);
});

test('rearranging: Place needs a lifted tile to be put down', () => {
    const f = setup();
    goTo(f, 'pickup');
    f.settle();
    assert.match(stepText(f), /Pick up a tile/);
    f.state.rearranging = true;
    f.settle();
    f.settle();
    assert.match(stepText(f), /Place it/);
    f.settle();
    assert.match(stepText(f), /Place it/);
    f.state.rearranging = false;
    f.settle();
    f.settle();
    assert.match(stepText(f), /All apps/);
});

test('All apps step finishes on a Home change or after visiting All apps', () => {
    const f = setup();
    goTo(f, 'all');
    f.state.view = 'all';
    f.settle();
    assert.match(stepText(f), /All apps/);
    f.state.view = 'home';
    f.settle();
    f.settle();
    assert.match(stepText(f), /Quick picks/);
});

test('Quick picks: the user chooses the shelf themselves, then adds a shortcut', () => {
    const f = setup();
    goTo(f, 'shelf');
    assert.equal(f.state.shelf, 'consoles', 'the tour never switches the shelf for the user');
    assert.match(stepText(f), /Choose Quick picks/);
    f.settle();
    assert.match(stepText(f), /Choose Quick picks/);
    f.state.shelf = 'quick';
    f.settle();
    f.settle();
    assert.match(stepText(f), /Add a Quick pick/);
    f.prefs.quickPicks = [{ type: 'radio' }];
    f.settle();
    f.settle();
    assert.match(stepText(f), /The top row/);
});

test('top row step finishes when Top Home layout changes; music step needs a source or station change', () => {
    const f = setup();
    f.prefs.homeHeader = { music: { visible: true } };
    goTo(f, 'toprow');
    assert.match(stepText(f), /Top Home layout/);
    f.prefs.music.enabled = true; // choosing a station must not count for this step
    f.settle();
    assert.match(stepText(f), /The top row/);
    f.prefs.homeHeader.music.visible = false;
    f.settle();
    f.settle();
    assert.match(stepText(f), /Music & Radio/);
    assert.doesNotMatch(stepText(f), /switched on/);
    f.prefs.music.radioId = 'somafm:groovesalad';
    f.settle();
    f.settle();
    assert.match(stepText(f), /Background/);
});

test('the shelf step is never skipped: if Quick picks is already chosen the user still opens Settings and returns', () => {
    const f = setup();
    f.state.shelf = 'quick';
    goTo(f, 'shelf');
    assert.match(stepText(f), /already Quick picks/);
    f.settle();
    assert.match(stepText(f), /already Quick picks/, 'waits for the user');
    f.state.view = 'settings';
    f.settle();
    assert.match(stepText(f), /already Quick picks/, 'still waiting while in Settings');
    f.state.view = 'home';
    f.settle();
    f.settle();
    assert.match(stepText(f), /Add a Quick pick/);
});

test('after choosing Quick picks in Settings the next step asks to go back to Home first', () => {
    const f = setup();
    goTo(f, 'shelf');
    f.state.view = 'settings';
    f.state.shelf = 'quick';
    f.settle();
    f.settle();
    assert.match(stepText(f), /Back to Home/);
    f.state.view = 'home';
    f.settle();
    assert.match(stepText(f), /Add a Quick pick/);
});

test('a step that starts from Home first asks to go Back to Home, and only then begins', () => {
    const f = setup();
    goTo(f, 'all');
    f.state.view = 'all';
    f.prefs.home = [{ id: 'x' }]; // the user added an app and is still in All apps
    f.settle();
    f.settle();
    assert.match(stepText(f), /Back to Home/);
    f.settle();
    assert.match(stepText(f), /Back to Home/, 'still waiting while away from Home');
    f.state.view = 'home';
    f.settle();
    assert.match(stepText(f), /Choose Quick picks/);
});

test('changes made while away from Home do not count for the step that starts afterwards', () => {
    const f = setup();
    f.state.view = 'all';
    f.Guide.start(f.Guide.steps.findIndex(s => s.id === 'quick'));
    assert.match(stepText(f), /Back to Home/);
    f.prefs.quickPicks = [{ type: 'radio' }]; // changed during the detour
    f.settle();
    f.settle();
    assert.match(stepText(f), /Back to Home/);
    f.state.view = 'home';
    f.settle();
    assert.match(stepText(f), /Add a Quick pick/, 'the step starts fresh after returning');
    f.settle();
    assert.match(stepText(f), /Add a Quick pick/, 'the earlier change is not counted');
});

test('skipping the Back-to-Home prompt starts the step where the user is', () => {
    const f = setup();
    f.state.view = 'all';
    f.Guide.start(f.Guide.steps.findIndex(s => s.id === 'quick'));
    f.key(404);
    assert.match(stepText(f), /Add a Quick pick/);
});

test('screen saver steps: pick a source from the saver menu, then use it and leave; Finish ends the tour', () => {
    const f = setup();
    goTo(f, 'saver-start');
    f.key(13);
    assert.equal(f.state.saver, true);
    assert.match(stepText(f), /Pick pictures for the screen saver/);
    f.settle();
    assert.match(stepText(f), /Pick pictures/, 'waits for a choice');
    f.prefs.wallpaper.liveProvider = 'nasa';
    f.settle();
    f.settle();
    assert.match(stepText(f), /In the screen saver/);
    f.settle();
    f.state.saver = false;
    f.state.view = 'home';
    f.settle();
    f.settle();
    assert.match(stepText(f), /You know the launcher/);
    f.key(13);
    assert.equal(f.Guide.isActive(), false);
    assert.deepEqual(JSON.parse(f.store['arn0.guide.v1']), { done: true });
    assert.equal(f.toasts.length, 1);
});

test('with the background Off the saver step says so and needs a real choice, not just opening the menu', () => {
    const f = setup();
    f.prefs.wallpaper.mode = 'off';
    goTo(f, 'saver-start');
    f.key(13);
    assert.match(stepText(f), /background is Off, so there are no pictures yet/);
    f.state.saverMenu = true;
    f.settle();
    f.state.saverMenu = false; // opened and closed without choosing
    f.settle();
    f.settle();
    assert.match(stepText(f), /Pick pictures/);
    f.prefs.wallpaper.mode = 'live';
    f.prefs.wallpaper.liveProvider = 'bing';
    f.settle();
    f.settle();
    assert.match(stepText(f), /In the screen saver/);
});

test('with pictures already set, opening and closing the saver menu is enough', () => {
    const f = setup();
    goTo(f, 'saver-start');
    f.key(13);
    assert.doesNotMatch(stepText(f), /background is Off/);
    f.state.saverMenu = true;
    f.settle();
    f.state.saverMenu = false;
    f.settle();
    f.settle();
    assert.match(stepText(f), /In the screen saver/);
});

test('holding Back opens the tour menu; a quick Back press does not', () => {
    const f = setup();
    goTo(f, 'move');
    f.key(10009);
    f.key(10009, { repeat: true });
    f.listenersUp(10009); // released before the hold time
    f.fireTimers();
    assert.equal(f.state.menu, undefined);
    f.key(10009);
    f.fireTimers();
    assert.equal(f.state.menu.title, 'Guided tour');
    assert.deepEqual([...f.state.menu.options.map(o => o.label)], ['Keep going', 'Skip this step', 'End tour']);
});

test('repeat Back presses are swallowed so holding Back does not leave the screen', () => {
    const f = setup();
    goTo(f, 'move');
    assert.equal(f.key(10009).stopped, false, 'first press acts normally');
    assert.equal(f.key(10009, { repeat: true }).stopped, true);
    f.listenersUp(10009);
    assert.equal(f.key(10009, { repeat: true, target: { tagName: 'INPUT' } }).stopped, false, 'typing is left alone');
});

test('menu: Skip this step advances, End tour ends, info steps offer no skip', () => {
    const f = setup();
    goTo(f, 'move');
    f.key(10009);
    f.fireTimers();
    f.state.view = 'home';
    f.state.menu.options[1].run();
    assert.match(stepText(f), /Open Settings/);

    f.key(10009);
    f.fireTimers();
    f.state.menu.options[2].run();
    assert.equal(f.Guide.isActive(), false);
    assert.deepEqual(JSON.parse(f.store['arn0.guide.v1']), { done: true });

    const g = setup();
    g.Guide.start(0);
    g.key(10009);
    g.fireTimers();
    assert.deepEqual([...g.state.menu.options.map(o => o.label)], ['Keep going', 'End tour']);
});

test('no menu opens on top of another menu, and other keys cancel a pending hold', () => {
    const f = setup();
    goTo(f, 'move');
    f.state.view = 'menu';
    f.key(10009);
    f.fireTimers();
    assert.equal(f.state.menu, undefined);
    f.state.view = 'home';
    f.key(10009);
    f.key(40);
    f.fireTimers();
    assert.equal(f.state.menu, undefined);
});

test('OK belongs to an open menu: on an info step it picks the menu option instead of continuing', () => {
    const f = setup();
    f.Guide.start(0);
    f.key(10009);
    f.fireTimers();
    assert.equal(f.state.view, 'menu');
    const ok = f.key(13);
    assert.equal(ok.stopped, false, 'the tour leaves OK to the menu');
    assert.match(stepText(f), /Welcome/, 'and does not advance');
    f.state.menu.options[1].run();
    assert.equal(f.Guide.isActive(), false, 'End tour works from the welcome step');
});

test('colour keys still work on remotes that have them', () => {
    const f = setup();
    goTo(f, 'move');
    assert.equal(f.key(404).stopped, true);
    assert.match(stepText(f), /Open Settings/);
    f.Guide.start(0);
    f.key(404);
    assert.match(stepText(f), /Welcome/);
    f.key(403);
    assert.equal(f.Guide.isActive(), false);
});

test('keys are untouched while the tour is not running', () => {
    const f = setup();
    for (const code of [13, 403, 404]) {
        const e = f.key(code);
        assert.equal(e.prevented, false);
        assert.equal(e.stopped, false);
    }
});

test('the card moves to whichever side leaves the highlighted element uncovered', () => {
    const f = setup();
    goTo(f, 'move');
    const top = () => f.card.className.split(' ').includes('guide-top');
    assert.equal(top(), false, 'no focus: stay at the bottom');
    f.state.focusRect = { top: 300, bottom: 500 };
    f.settle();
    assert.equal(top(), false, 'focus mid-screen clears the bottom band');
    f.state.focusRect = { top: 760, bottom: 960 };
    f.settle();
    assert.equal(top(), true, 'focus in the bottom band moves the card up');
    f.state.focusRect = { top: 100, bottom: 200 };
    f.settle();
    assert.equal(top(), false, 'focus near the top moves it back down');
    f.state.focusRect = { top: 0, bottom: 1080 };
    f.settle();
    assert.equal(top(), false, 'a tall element covering both bands keeps the card where it is');
});

test('steps with a fixed top position ignore focus', () => {
    const f = setup();
    goTo(f, 'saver');
    f.state.focusRect = { top: 100, bottom: 200 };
    f.settle();
    assert.ok(f.card.className.split(' ').includes('guide-top'));
});

test('the card sits above remote hints and the screensaver, below toast and busy', () => {
    const css = readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
    const z = selector => {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return Number(css.match(new RegExp(escaped + ' \\{[^}]*z-index: (\\d+)'))[1]);
    };
    assert.ok(z('.guide') > z('.hints'));
    assert.ok(z('.guide') > z('.overlay'));
    assert.ok(z('.guide') > z('#screensaver'));
    assert.ok(z('#toast') > z('.guide'));
    assert.ok(z('#busy') > z('.guide'));
});
