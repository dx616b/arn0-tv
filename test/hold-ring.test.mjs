import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/hold-ring.js', import.meta.url), 'utf8');

function setup() {
    const listeners = {};
    const timers = new Map();
    let nextId = 0;
    const classes = new Set();
    const fill = { style: {} };
    const root = {
        style: {}, offsetWidth: 72,
        classList: { add: c => classes.add(c), remove: c => classes.delete(c) },
        querySelector: () => fill
    };
    let focusRect = null;
    const stage = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 960 }), offsetWidth: 1920 };
    const doc = {
        hidden: false,
        addEventListener: (n, fn) => { listeners['doc:' + n] = fn; },
        getElementById: id => (id === 'stage' ? stage : root),
        querySelector: () => (focusRect ? { getBoundingClientRect: () => focusRect } : null)
    };
    const ctx = vm.createContext({
        setTimeout: fn => { timers.set(++nextId, fn); return nextId; },
        clearTimeout: id => timers.delete(id),
        document: doc
    });
    ctx.window = ctx;
    ctx.addEventListener = (n, fn) => { listeners[n] = fn; };
    vm.runInContext(source, ctx);
    return {
        ring: ctx.HoldRing, doc, root, fill, classes, timers, listeners,
        focus: rect => { focusRect = rect; },
        down: (keyCode, repeat = false) => listeners.keydown({ keyCode, repeat }),
        up: keyCode => listeners.keyup({ keyCode }),
        fire: () => { const q = [...timers.values()]; timers.clear(); q.forEach(fn => fn()); }
    };
}

test('start shows the ring for the given duration and restarts it on every hold', () => {
    const f = setup();
    f.down(13);
    f.ring.start(600);
    assert.equal(f.classes.has('run'), true);
    assert.equal(f.fill.style.animationDuration, '600ms');
    f.ring.start(900);
    assert.equal(f.fill.style.animationDuration, '900ms');
    assert.equal(f.classes.has('run'), true);
});

test('the ring is a fixed bottom-right corner indicator, not tied to the focused element', () => {
    const css = readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
    const rule = css.match(/\.hold-ring \{([^}]*)\}/)[1];
    assert.match(rule, /right: \d+px/);
    assert.match(rule, /bottom: \d+px/);
    assert.match(rule, /width: (\d+)px/);
    assert.ok(Number(rule.match(/width: (\d+)px/)[1]) <= 56, 'small');
    assert.doesNotMatch(readFileSync(new URL('../src/js/hold-ring.js', import.meta.url), 'utf8'), /getBoundingClientRect/);
});

test('release of the held key, another key, blur and hiding all cancel it; repeats do not', () => {
    const cancel = [
        f => f.up(13),
        f => f.down(40),
        f => f.listeners.blur(),
        f => { f.doc.hidden = true; f.listeners['doc:visibilitychange'](); }
    ];
    for (const [i, how] of cancel.entries()) {
        const f = setup();
        f.down(13);
        f.ring.start(600);
        f.down(13, true);
        assert.equal(f.classes.has('run'), true, 'a repeat of the same key keeps it running');
        how(f);
        assert.equal(f.classes.has('run'), false, 'cancel case ' + i);
    }
    const f = setup();
    f.down(13);
    f.ring.start(600);
    f.up(38);
    assert.equal(f.classes.has('run'), true, 'releasing some other key does not cancel it');
});

test('the ring clears itself shortly after the hold would have completed', () => {
    const f = setup();
    f.down(13);
    f.ring.start(600);
    f.fire();
    assert.equal(f.classes.has('run'), false);
});

test('every hold timer starts the ring, and it layers above the tour card but below toast and busy', () => {
    const read = n => readFileSync(new URL('../src/js/' + n, import.meta.url), 'utf8');
    const count = (n, re) => (read(n).match(re) || []).length;
    const start = /HoldRing\.start\(/g;
    assert.equal(count('home.js', start), 5);
    assert.equal(count('screensaver.js', start), 1);
    assert.equal(count('settings-home-layout.js', start), 1);
    assert.equal(count('settings-music-pickers.js', start), 1);
    assert.equal(count('guide.js', start), 1);
    const css = readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
    const z = sel => Number(css.match(new RegExp(sel.replace(/\./g, '\\.') + ' \\{[^}]*z-index: (\\d+)'))[1]);
    assert.ok(z('.hold-ring') > z('.guide'));
    assert.ok(z('#busy') > z('.hold-ring'));
    assert.ok(z('#toast') > z('.hold-ring'));
});
