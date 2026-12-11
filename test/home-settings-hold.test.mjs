import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
function functionSource(name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    return source.slice(start, end);
}
function setup() {
    const listeners = {};
    const timers = new Map();
    const moves = [];
    const opened = [];
    let nextTimer = 0;
    let current = 'home';
    let saver = false;
    const ctx = vm.createContext({
        settingsUpTimer: null, settingsUpHeld: false, settingsUpFired: false, settingsUpCancelled: false,
        HOLD_MS: 400, KEY: { UP: 38 }, state: { tvMode: false }, rearrange: { active: false },
        document: { hidden: false, addEventListener: (name, fn) => { listeners[name] = fn; } },
        addEventListener: (name, fn) => { listeners[name] = fn; },
        setTimeout: fn => { timers.set(++nextTimer, fn); return nextTimer; },
        clearTimeout: id => timers.delete(id),
        Screensaver: { isOpen: () => saver },
        UI: { current: () => current, show: name => { ctx.cancelSettingsUp(); current = name; opened.push(name); },
            moveFocus: (...args) => moves.push(args) }
    });
    ctx.window = ctx;
    for (const name of ['settingsHoldAllowed', 'cancelSettingsUp', 'resetSettingsUp', 'registerSettingsHold']) {
        vm.runInContext(functionSource(name), ctx);
    }
    ctx.registerSettingsHold();
    function key(type, code = 38, repeat = false) {
        const event = { keyCode: code, repeat, prevented: false, stopped: false,
            preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
        listeners[type](event);
        return event;
    }
    return { ctx, listeners, timers, moves, opened, key,
        view: name => { current = name; ctx.cancelSettingsUp(); },
        saver: value => { saver = value; },
        fire() { const queued = [...timers.values()]; timers.clear(); queued.forEach(fn => fn()); } };
}

test('short Up moves once on release and does not open Settings', () => {
    const f = setup();
    assert.equal(f.key('keydown').prevented, true);
    assert.deepEqual(f.moves, [], 'do not move while it may become a hold');
    f.key('keyup');
    assert.deepEqual(f.moves, [[-1, 0]]);
    f.fire();
    assert.deepEqual(f.opened, []);
});

test('hold Up opens Settings once and suppresses repeats until the physical key is released', () => {
    const f = setup();
    f.key('keydown');
    f.key('keydown', 38, true);
    assert.equal(f.timers.size, 1);
    f.fire();
    assert.deepEqual(f.opened, ['settings']);
    assert.deepEqual(f.moves, [], 'a held Up opens Settings without moving Home focus');
    assert.equal(f.key('keydown', 38, true).stopped, true);
    f.key('keyup');
    assert.deepEqual(f.moves, [], 'hold repeats and release do not move focus');
    assert.equal(f.key('keydown').prevented, false, 'ordinary Settings navigation is unaffected after release');
});

test('leaving Home, another key, blur and backgrounding cancel pending Settings holds', () => {
    for (const cancel of [f => f.view('menu'), f => f.key('keydown', 40), f => f.listeners.blur(),
        f => { f.ctx.document.hidden = true; f.listeners.visibilitychange(); }]) {
        const f = setup();
        f.key('keydown'); cancel(f); f.fire(); f.key('keyup');
        assert.deepEqual(f.opened, []);
        assert.deepEqual(f.moves, [], 'canceled holds do not become short Up taps');
    }
});

test('screensaver, rearranging, HDMI and other views retain their own Up behavior', () => {
    for (const change of [f => f.view('screensaver'), f => f.saver(true), f => f.view('settings'),
        f => { f.ctx.rearrange.active = true; }, f => { f.ctx.state.tvMode = true; }]) {
        const f = setup(); change(f);
        assert.equal(f.key('keydown').prevented, false);
        assert.equal(f.timers.size, 0);
    }
});

test('Home has no settings gear or invisible gear focus target', () => {
    const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
    assert.doesNotMatch(html, /id="gear"/);
    assert.doesNotMatch(source, /top\.push\(\$\('gear'\)\)/);
    assert.match(source, /\['Hold ▲', 'Settings'\]/);
});
