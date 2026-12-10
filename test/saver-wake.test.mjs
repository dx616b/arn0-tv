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
        dark: false, open: true, screenIsOff: false, openedAt: 0, layers: null, front: 0,
        $: id => (id === 'ss-dark' ? veil : id === 'screensaver' ? { classList: { add: c => rootClasses.add(c), remove: c => rootClasses.delete(c) } } : null),
        DevLog: { log: m => logs.push(m) },
        KeepAwake: { stop: () => calls.push('keep-stop'), start: () => calls.push('keep-start') },
        ScreenOff: { onDark: cb => { onDarkCb = cb; } },
        hideChrome() {}, clearPeeks() {}, freezePan() {}, showChrome: () => calls.push('chrome'), renderMusic() {}, updateClock() {},
        syncClockDrift() {}, darkAfter: () => ({ label: '15 min' }), Date
    });
    ctx.window = ctx;
    vm.runInContext(fn('goDark'), ctx);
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

test('when the TV confirms its screen is off the black overlay is lifted at once, but the saver stays dark', () => {
    const f = setup();
    f.ctx.goDark();
    f.fire(null);
    assert.equal(f.veil.style.opacity, '0');
    assert.equal(f.veil.style.transition, 'none');
    assert.equal(f.ctx.screenIsOff, true);
    assert.equal(f.ctx.dark, true, 'the first key still only wakes the saver');
    assert.ok(f.logs.some(l => /TV screen is off; the black overlay is lifted/.test(l)));
});

test('a failed screen off, a late answer after waking, or a closed saver leaves the overlay alone', () => {
    let f = setup();
    f.ctx.goDark();
    f.fire('no-shard');
    assert.equal(f.veil.style.opacity, '1');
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

test('waking from black clears the overlay quickly (it used to fade out over 10 s) and logs the wake', () => {
    const wake = fn('wakeFromDark');
    assert.match(wake, /veil\.style\.transition = 'opacity 250ms linear';\s*veil\.style\.opacity = '0';/);
    assert.match(wake, /if \(screenIsOff\) \{\s*screenIsOff = false;\s*DevLog\.log\('Screen saver woke after the TV screen was off'\);/);
    assert.match(css, /\.ss-dark \{[^}]*transition: opacity 10000ms linear;/, 'the slow fade in is only for going dark');
    assert.match(source, /pausedLeg = null;\s*dark = false;\s*screenIsOff = false;/, 'reset on open');
    assert.match(source, /chromeHidden = false;\s*dark = false;\s*screenIsOff = false;/, 'reset on close');
});
