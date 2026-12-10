import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/screensaver.js', import.meta.url), 'utf8');
function functionSource(name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n    }', start) + '\n    }'.length);
}
const flagsSource = source.slice(source.indexOf('    var RENDER_TEST = ['), source.indexOf('    var DECODE_MAX_MS'));

function setup(initial) {
    const classes = new Set();
    const logs = [];
    let saved = 0;
    let labRendered = 0;
    const ss = { renderTest: initial };
    const root = { classList: { add: c => classes.add(c), remove: c => classes.delete(c) } };
    const ctx = vm.createContext({
        prefs: () => ss,
        Prefs: { save: () => { saved++; } },
        DevLog: { log: m => logs.push(m) },
        $: id => (id === 'screensaver' ? root : null),
        Home: { renderLab: () => { labRendered++; } }
    });
    ctx.window = ctx;
    vm.runInContext(flagsSource, ctx);
    for (const name of ['renderTestOn', 'applyRenderTest', 'setRenderTest', 'renderTestActions']) {
        vm.runInContext(functionSource(name), ctx);
    }
    return { ctx, ss, classes, logs, saves: () => saved, labs: () => labRendered };
}

test('only known switches that are on become classes when the saver opens, and each open starts clean', () => {
    const f = setup(['no-backface', 'bogus', 'no-fade']);
    f.classes.add('rt-no-orient'); // left over from an earlier open
    f.ctx.applyRenderTest();
    assert.deepEqual([...f.classes].sort(), ['rt-no-backface', 'rt-no-fade']);
    assert.ok(f.logs.some(l => /render test: no-backface, no-fade/.test(l)), 'the log names the variant in use');
});

test('nothing is applied or logged when no switch is on, or the pref is missing or malformed', () => {
    for (const initial of [[], undefined, 'no-fade', null]) {
        const f = setup(initial);
        f.ctx.applyRenderTest();
        assert.equal(f.classes.size, 0);
        assert.equal(f.logs.length, 0);
    }
});

test('a Lab switch toggles one flag, saves, relabels its own row, and leaves the others alone', () => {
    const f = setup(['no-fade']);
    const actions = [...f.ctx.renderTestActions()];
    assert.equal(actions.length, 7, 'six switches and a reset');
    const orient = actions.find(a => /EXIF/.test(a.label));
    assert.match(orient.label, /off$/);
    const row = { textContent: '' };
    orient.run(row);
    assert.deepEqual([...f.ss.renderTest].sort(), ['no-fade', 'no-orient']);
    assert.match(row.textContent, /ON$/);
    assert.equal(f.saves(), 1);
    assert.ok(f.logs.some(l => /applies the next time the saver opens/.test(l)));
    orient.run(row);
    assert.deepEqual([...f.ss.renderTest], ['no-fade']);
    assert.match(row.textContent, /off$/);
});

test('reset all clears every switch and rebuilds the Lab list', () => {
    const f = setup(['no-fade', 'no-backface']);
    const reset = [...f.ctx.renderTestActions()].find(a => /reset all/.test(a.label));
    reset.run();
    assert.deepEqual([...f.ss.renderTest], []);
    assert.equal(f.saves(), 1);
    assert.equal(f.labs(), 1);
});

test('the switches are applied on open, listed in Lab, and each has a CSS rule', () => {
    assert.match(source, /applyRenderTest\(\);\s*var now = Date\.now\(\);|rootOpen\.classList\.remove\([^)]*\);\s*applyRenderTest\(\);/);
    assert.match(source, /actions: renderTestActions,/);
    assert.match(fs.readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8'),
        /Screensaver\.actions\(\)/);
    assert.match(fs.readFileSync(new URL('../src/js/prefs.js', import.meta.url), 'utf8'), /renderTest: \[\]/);
    const css = fs.readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
    // pixel-steps needs no CSS: it changes how the position is written, not how the layer is drawn
    for (const flag of ['no-backface', 'no-willchange', 'no-orient', 'no-overscan', 'no-fade']) {
        assert.ok(css.includes('#screensaver.rt-' + flag), flag);
    }
});

test('whole-pixel drift: only integer poses are written, only when they change, and it stops with the leg', () => {
    const intervals = new Map();
    let next = 0;
    const clock = { now: 1000 };
    const written = [];
    const el = { style: { set transform(v) { written.push(v); } } };
    const ctx = vm.createContext({
        STEP_MS: 250, open: true,
        setInterval: fn => { intervals.set(++next, fn); return next; },
        clearInterval: id => intervals.delete(id),
        Date: { now: () => clock.now },
        legU: (leg, now) => leg.from + (leg.to - leg.from) * Math.max(0, Math.min(1, (now - leg.start) / leg.dur)),
        // the real pose math, so the strings checked are the ones the TV would get
        pose: (layer, u) => 'translate3d(' + Math.round(u * 128) + 'px,' + Math.round(u * 72) + 'px,0)'
    });
    vm.runInContext(functionSource('stopStep') + '\n' + functionSource('stepLeg'), ctx);
    const layer = { _leg: { from: -1, to: 1, start: 1000, dur: 75000 }, _step: 0 };
    ctx.stepLeg(layer, el);
    assert.equal(intervals.size, 1);
    const tick = [...intervals.values()][0];
    for (let t = 0; t <= 75000; t += 250) {
        clock.now = 1000 + t;
        tick();
    }
    assert.ok(written.length > 100, 'it moved: ' + written.length);
    assert.ok(written.every(v => /^translate3d\(-?\d+px,-?\d+px,0\)$/.test(v)), 'whole pixels only');
    assert.equal(new Set(written).size, written.length, 'a step is written only when the pose changed');
    assert.equal(written[0], 'translate3d(-128px,-72px,0)');
    assert.equal(written[written.length - 1], 'translate3d(128px,72px,0)');
    assert.equal(intervals.size, 0, 'the timer ends with the leg');
    assert.equal(layer._step, 0);
});

test('stepping stops when its leg is replaced or cleared, and never runs for a closed saver', () => {
    const intervals = new Map();
    let next = 0;
    const ctx = vm.createContext({
        STEP_MS: 250, open: true,
        setInterval: fn => { intervals.set(++next, fn); return next; },
        clearInterval: id => intervals.delete(id),
        Date: { now: () => 1000 }, legU: () => 0, pose: () => 'translate3d(0px,0px,0)'
    });
    vm.runInContext(functionSource('stopStep') + '\n' + functionSource('stepLeg'), ctx);
    const layer = { _leg: { from: 0, to: 1, start: 0, dur: 99999 }, _step: 0 };
    const el = { style: {} };
    ctx.stepLeg(layer, el);
    ctx.stepLeg(layer, el);
    assert.equal(intervals.size, 1, 'a new leg replaces the old timer');
    layer._leg = null;
    [...intervals.values()][0]();
    assert.equal(intervals.size, 0, 'a cleared leg ends it');
    layer._leg = { from: 0, to: 1, start: 0, dur: 99999 };
    ctx.stepLeg(layer, el);
    ctx.open = false;
    [...intervals.values()][0]();
    assert.equal(intervals.size, 0, 'a closed saver ends it');
});

test('every place that ends or freezes a leg stops the timer, and the step branch is only used when switched on', () => {
    assert.match(source, /function applyPose\(layer, u\) \{\s*stopStep\(layer\);/);
    assert.match(source, /stopStep\(layer\);\s*layer\._leg = null;\s*layer\._frozen = null;/, 'release');
    assert.match(source, /stopStep\(l\);\s*l\._leg = null;/, 'teardown');
    assert.match(source, /stopStep\(layer0\);/, 'drift off / paused');
    assert.match(source, /if \(stepPanOn\(\)\) \{/);
    assert.match(source, /\['pixel-steps', 'drift in whole pixels \(timer\)'\]/);
});

test('Lab passes the row to an action and no longer stacks a log listener per render', () => {
    const home = fs.readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
    assert.match(home, /activate: function \(item, el\) \{ if \(item && item\.run\) item\.run\(el\); \}/);
    assert.match(home, /if \(!labLogHooked\) \{\s*labLogHooked = true;\s*DevLog\.onLine\(paintLabLog\);/);
});
