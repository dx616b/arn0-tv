import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/screensaver.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
function fn(name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n    }\n', start) + 7);
}

function setup() {
    const veil = { style: {} };
    const rootClasses = new Set();
    const logs = [];
    const calls = [];
    let onDarkCb = null;
    const ctx = vm.createContext({
        dark: false, open: true, screenIsOff: false, openedAt: 0, layers: [{ _frozen: null }], front: 0,
        $: id => (id === 'ss-dark' ? veil : id === 'screensaver' ? { classList: { add: c => rootClasses.add(c), remove: c => rootClasses.delete(c) } } : null),
        DevLog: { log: m => logs.push(m) },
        KeepAwake: { stop: () => calls.push('keep-stop'), start: () => calls.push('keep-start') },
        ScreenOff: { onDark: cb => { onDarkCb = cb; } },
        hideChrome() {}, clearPeeks() {}, freezePan() {}, showChrome: () => calls.push('chrome'), renderMusic: () => calls.push('renderMusic'),
        updateClock: () => calls.push('updateClock'), startPan: () => calls.push('startPan'), continueFrozen: () => calls.push('continueFrozen'), Music: undefined,
        syncClockDrift() {}, darkAfter: () => ({ label: '15 min' }), Date
    });
    ctx.window = ctx;
    vm.runInContext(fn('goDark') + fn('wakeFromDark'), ctx);
    return { ctx, veil, rootClasses, logs, calls, fire: reason => onDarkCb(reason), hasCb: () => !!onDarkCb };
}

test('going dark fades the black in slowly, and asks the TV to switch its screen off', () => {
    const f = setup();
    f.veil.style.transition = 'none';
    f.ctx.goDark();
    assert.equal(f.veil.style.opacity, '1');
    assert.equal(f.veil.style.transition, '', 'the stylesheet fade (10 s) applies again');
    assert.ok(f.rootClasses.has('is-dark'));
    assert.equal(f.hasCb(), true);
});

test('when the TV confirms its screen is off the saver runs again with its text hidden, not frozen waiting for a key', () => {
    const f = setup();
    f.ctx.goDark();
    f.fire(null);
    assert.equal(f.veil.style.opacity, '0');
    assert.equal(f.veil.style.transition, 'none');
    assert.equal(f.ctx.screenIsOff, true);
    assert.equal(f.ctx.dark, false, 'no black state left to wake from: the key that wakes the TV may never reach the app');
    assert.ok(!f.rootClasses.has('is-dark'));
    assert.deepEqual(f.calls.filter(c => c === 'keep-start' || c === 'chrome'), [], 'no keep-awake clip and no text while the TV screen is off');
    assert.ok(f.calls.includes('renderMusic') && f.calls.includes('updateClock') && f.calls.includes('startPan'), 'clock, music and drift run again');
    assert.ok(f.logs.some(l => /TV screen is off; the saver runs again with its text hidden/.test(l)));
});

test('a failed screen off, a late answer after waking, or a closed saver leaves the saver as it was', () => {
    let f = setup();
    f.ctx.goDark();
    f.fire('no-shard');
    assert.equal(f.veil.style.opacity, '1');
    assert.equal(f.ctx.dark, true);
    assert.equal(f.ctx.screenIsOff, false);
    f = setup();
    f.ctx.goDark();
    f.ctx.dark = false;   // woken before the answer arrived
    f.fire(null);
    assert.equal(f.veil.style.opacity, '1', 'untouched: waking owns the veil now');
    f = setup();
    f.ctx.goDark();
    f.ctx.open = false;
    f.fire(null);
    assert.equal(f.ctx.screenIsOff, false);
});

test('a real wake from black still shows the text and clears the overlay quickly (it used to fade out over 10 s)', () => {
    const wake = fn('wakeFromDark');
    assert.match(wake, /veil\.style\.transition = quiet \? 'none' : 'opacity 250ms linear';\s*veil\.style\.opacity = '0';/);
    assert.match(wake, /if \(!quiet\) showChrome\(\);/);
    assert.match(wake, /if \(window\.KeepAwake && !quiet\) KeepAwake\.start\(\);/);
    assert.match(css, /\.ss-dark \{[^}]*transition: opacity 10000ms linear;/, 'the slow fade in is only for going dark');
    assert.match(source, /pausedLeg = null;\s*dark = false;\s*screenIsOff = false;/, 'reset on open');
    assert.match(source, /chromeHidden = false;\s*dark = false;\s*screenIsOff = false;/, 'reset on close');
    assert.match(source, /if \(screenIsOff\) \{\s*screenIsOff = false;[\s\S]*?DevLog\.log\('Screen saver: key ' \+ k \+ ' after the TV screen was off'\);/);
});

test('while the TV screen is off no new photo is fetched, and photo changes resume with the first key', () => {
    assert.match(fn('tick'), /if \(!paused && !screenIsOff && rotating\(\) && now >= nextPhotoAt\) \{\s*advancePhoto\(\);/);
    const run = screenIsOff => {
        const calls = [];
        const ctx = vm.createContext({
            dark: false, paused: false, screenIsOff, openedAt: 0, nextPhotoAt: 0, nextPanAt: 0, chromeHidden: true, lastChromeAt: 0,
            Date: { now: () => 1000 }, darkAfter: () => ({ ms: 0 }), chromeHide: () => ({ ms: 0 }), rotating: () => true,
            updateClock: () => calls.push('clock'), advancePhoto: () => calls.push('photo'), startPan: () => calls.push('pan'), goDark() {}, hideChrome() {}
        });
        vm.runInContext(fn('tick'), ctx);
        ctx.tick();
        return calls;
    };
    assert.deepEqual(run(false), ['clock', 'photo']);
    assert.deepEqual(run(true), ['clock'], 'the clock still runs, no photo is fetched');
});

test('the screen is switched off once: no second go-dark while it is off, and a key starts the go-dark clock again', () => {
    const run = ({ screenIsOff, elapsed }) => {
        const calls = [];
        const ctx = vm.createContext({
            dark: false, paused: false, screenIsOff, openedAt: 0, nextPhotoAt: Infinity, nextPanAt: 0, chromeHidden: true, lastChromeAt: 0,
            Date: { now: () => elapsed }, darkAfter: () => ({ ms: 900000 }), chromeHide: () => ({ ms: 0 }), rotating: () => false,
            updateClock: () => calls.push('clock'), advancePhoto() {}, startPan() {}, goDark: () => calls.push('dark'), hideChrome() {}
        });
        vm.runInContext(fn('tick'), ctx);
        ctx.tick();
        return calls;
    };
    assert.deepEqual(run({ screenIsOff: false, elapsed: 900000 }), ['dark'], 'normal: goes dark after the set time');
    assert.deepEqual(run({ screenIsOff: true, elapsed: 900000 }), ['clock'], 'screen already off: no second Picture Off');
    assert.deepEqual(run({ screenIsOff: true, elapsed: 5 * 900000 }), ['clock'], 'however long it stays off');
    assert.match(source, /if \(screenIsOff\) \{\s*screenIsOff = false;\s*\/\/ Someone is here: the go-dark clock starts again from this key\.\s*openedAt = Date\.now\(\);/);
});
