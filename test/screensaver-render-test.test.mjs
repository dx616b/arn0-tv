import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/screensaver.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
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
    assert.equal(actions.length, 16, 'fifteen switches and a reset');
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

function stepperSandbox(overrides) {
    const timeouts = new Map();
    let next = 0;
    const clock = { now: 1000 };
    const ctx = vm.createContext(Object.assign({
        STEP_SCAN_MS: 16, STEP_MAX_MS: 1000, open: true,
        setTimeout: (fn, ms) => { timeouts.set(++next, { fn, at: clock.now + ms }); return next; },
        clearTimeout: id => timeouts.delete(id),
        Date: { now: () => clock.now },
        legU: (leg, now) => leg.from + (leg.to - leg.from) * Math.max(0, Math.min(1, (now - leg.start) / leg.dur)),
        // the real pose rounding, so the strings checked are the ones the TV would get
        pose: (layer, u) => 'translate3d(' + Math.round(u * 128) + 'px,' + Math.round(u * 72) + 'px,0)'
    }, overrides));
    vm.runInContext(['stopStep', 'nextStepDelay', 'stepLeg'].map(functionSource).join('\n'), ctx);
    // Run the scheduled timers in time order until `until`.
    function runTo(until) {
        for (;;) {
            let id = 0;
            let due = Infinity;
            for (const [k, t] of timeouts) if (t.at < due) { due = t.at; id = k; }
            if (!id || due > until) break;
            clock.now = due;
            const t = timeouts.get(id);
            timeouts.delete(id);
            t.fn();
        }
        clock.now = Math.max(clock.now, until);
    }
    return { ctx, clock, timeouts, runTo };
}

test('whole-pixel drift: only integer poses, written when due, and it ends with the leg', () => {
    const f = stepperSandbox();
    const writes = [];
    const el = { style: { set transform(v) { writes.push([f.clock.now, v]); } } };
    const layer = { _leg: { from: -1, to: 1, start: 1000, dur: 75000 }, _step: 0 };
    f.ctx.stepLeg(layer, el);
    f.runTo(1000 + 75000 + 2000);
    assert.ok(writes.length > 300, 'it moved: ' + writes.length);
    assert.ok(writes.every(([, v]) => /^translate3d\(-?\d+px,-?\d+px,0\)$/.test(v)), 'whole pixels only');
    assert.equal(new Set(writes.map(w => w[1])).size, writes.length, 'a step is written only when the pose changed');
    assert.equal(writes[0][1], 'translate3d(-128px,-72px,0)');
    assert.equal(writes[writes.length - 1][1], 'translate3d(128px,72px,0)');
    assert.equal(f.timeouts.size, 0, 'nothing left scheduled after the leg');
    assert.equal(layer._step, 0);

    // Each step lands within one look-ahead of when the pose really changed, not on the next tick
    // of a fixed 250 ms timer (which made 250/250/500 ms rhythms).
    const exactPose = t => 'translate3d(' + Math.round((-1 + 2 * (t - 1000) / 75000) * 128) + 'px,' +
        Math.round((-1 + 2 * (t - 1000) / 75000) * 72) + 'px,0)';
    let late = 0;
    for (const [at, v] of writes.slice(1, -1)) {
        let due = at;
        while (due > 1000 && exactPose(due - 1) === v) due--;   // the moment this pose became correct
        late = Math.max(late, at - due);
    }
    assert.ok(late <= 16, 'steps land when due; worst lateness ' + late + ' ms');
});

test('stepping stops when its leg is replaced or cleared, and never runs for a closed saver', () => {
    const f = stepperSandbox();
    const el = { style: {} };
    const layer = { _leg: { from: 0, to: 1, start: 1000, dur: 99999 }, _step: 0 };
    f.ctx.stepLeg(layer, el);
    f.ctx.stepLeg(layer, el);
    assert.equal(f.timeouts.size, 1, 'a new leg replaces the old timer');
    layer._leg = null;
    f.runTo(f.clock.now + 2000);
    assert.equal(f.timeouts.size, 0, 'a cleared leg ends it');
    layer._leg = { from: 0, to: 1, start: f.clock.now, dur: 99999 };
    f.ctx.stepLeg(layer, el);
    f.ctx.open = false;
    f.runTo(f.clock.now + 2000);
    assert.equal(f.timeouts.size, 0, 'a closed saver ends it');
    f.ctx.open = true;
    layer._leg = { from: 0, to: 1, start: f.clock.now, dur: 99999 };
    f.ctx.stepLeg(layer, el);
    f.ctx.stopStep(layer);
    assert.equal(f.timeouts.size, 0, 'stopStep cancels what is scheduled');
});

test('every place that ends or freezes a leg stops the timer, and the step branch is only used when switched on', () => {
    assert.match(source, /function applyPose\(layer, u\) \{\s*stopStep\(layer\);/);
    assert.match(source, /stopStep\(layer\);\s*layer\._leg = null;\s*layer\._frozen = null;\s*releaseCanvas\(layer\);/, 'release');
    assert.match(source, /stopStep\(l\);\s*l\._leg = null;[\s\S]*?releaseCanvas\(l\);/, 'teardown');
    assert.match(source, /stopStep\(layer0\);/, 'drift off / paused');
    assert.match(source, /if \(stepPanOn\(\)\) \{/);
    assert.match(source, /\['pixel-steps', 'drift in whole pixels \(timer\)'\]/);
});

test('canvas mode: photos are drawn with the same fit as the <img> they replace, and freed afterwards', () => {
    const calls = [];
    const canvases = [];
    const makeCanvas = () => {
        const cv = {
            width: -1, height: -1, className: '', style: {},
            getContext: () => ({
                set imageSmoothingQuality(v) { cv.quality = v; },
                set filter(v) { cv.filter = v; },
                drawImage: (...a) => calls.push(a)
            })
        };
        canvases.push(cv);
        return cv;
    };
    const ctx = vm.createContext({
        VIEW_W: 1920, VIEW_H: 1080, canvasMode: true, canvasScale: 1, canvasSoft: false, canvasFeather: false, canvasFeatherPx: 10, EDGE_FEATHER_PX: 10,
        document: { createElement: tag => { assert.equal(tag, 'canvas'); return makeCanvas(); } }
    });
    for (const name of ['sharpEl', 'photoCanvas', 'drawPhoto', 'releaseCanvas']) vm.runInContext(functionSource(name), ctx);
    const children = [];
    const layer = {
        style: { width: '2112px', height: '1188px' },
        classList: { contains: c => layer._canvas && c === 'ss-canvas' },
        querySelector: sel => (sel === '.ss-photo-canvas' ? children.find(c => c.className === 'ss-photo-canvas') || null
            : { cls: sel }),
        appendChild: el => { children.push(el); }
    };
    const img = { id: 'preloaded' };

    // Landscape: cover the oversized 2112x1188 layer with a 3840x2160 photo, centred
    ctx.drawPhoto(layer, img, 3840, 2160, false);
    assert.equal(canvases.length, 1);
    assert.deepEqual([canvases[0].width, canvases[0].height], [2112, 1188]);
    assert.equal(canvases[0].quality, 'high');
    let [src, x, y, w, h] = calls[0];
    assert.equal(src, img);
    assert.ok(Math.abs(w / h - 3840 / 2160) < 1e-9, 'aspect kept');
    assert.ok(w >= 2112 && h >= 1188, 'covers the whole layer');
    assert.ok(Math.abs(x - (2112 - w) / 2) < 1e-9 && Math.abs(y - (1188 - h) / 2) < 1e-9, 'centred');
    assert.equal(canvases[0].style.width, '', 'landscape fills the layer through CSS');

    // A wider-than-16:9 photo is cropped at the sides
    ctx.drawPhoto(layer, img, 4000, 1000, false);
    [, , , w, h] = calls[1];
    assert.equal(h, 1188);
    assert.ok(w > 2112);

    // Portrait: the canvas is only the photo, centred, not the whole screen
    ctx.drawPhoto(layer, img, 1000, 1500, true);
    assert.deepEqual([canvases[0].width, canvases[0].height], [720, 1080], 'the photo, not 1920x1080');
    assert.deepEqual([canvases[0].style.left, canvases[0].style.top, canvases[0].style.width, canvases[0].style.height],
        ['600px', '0px', '720px', '1080px']);
    assert.deepEqual(calls[2].slice(1), [0, 0, 720, 1080], 'drawn to fill that canvas');

    // ...and landscape afterwards clears the portrait sizing again (the canvas is reused)
    ctx.drawPhoto(layer, img, 3840, 2160, false);
    assert.deepEqual([canvases[0].style.left, canvases[0].style.width], ['', '']);
    assert.deepEqual([canvases[0].width, canvases[0].height], [2112, 1188]);

    // Twice the resolution: a backing store of 2x, the same picture, still centred
    ctx.canvasScale = 2;
    ctx.drawPhoto(layer, img, 1000, 1500, true);
    assert.deepEqual([canvases[0].width, canvases[0].height], [1440, 2160]);
    assert.equal(canvases[0].style.width, '720px', 'shown at the same size');
    assert.deepEqual(calls[4].slice(1), [0, 0, 1440, 2160]);
    ctx.drawPhoto(layer, img, 3840, 2160, false);
    assert.deepEqual([canvases[0].width, canvases[0].height], [4224, 2376]);
    ctx.canvasScale = 1;

    // Softened: a light blur of half a CSS pixel, in canvas pixels, and only when switched on
    assert.equal(canvases[0].filter, undefined);
    ctx.canvasSoft = true;
    ctx.canvasScale = 2;
    ctx.drawPhoto(layer, img, 3840, 2160, false);
    assert.equal(canvases[0].filter, 'blur(1px)');
    ctx.canvasScale = 3;
    ctx.drawPhoto(layer, img, 3840, 2160, false);
    assert.equal(canvases[0].filter, 'blur(1.5px)');
    assert.deepEqual([canvases[0].width, canvases[0].height], [6336, 3564]);
    ctx.canvasSoft = false;
    ctx.canvasScale = 1;

    // the canvas is reused for the next photo, and freed when the layer is released
    assert.equal(canvases.length, 1);
    ctx.releaseCanvas(layer);
    assert.deepEqual([canvases[0].width, canvases[0].height], [0, 0]);

    // the moving element follows the mode
    layer._canvas = true;
    assert.deepEqual(ctx.sharpEl(layer), canvases[0], 'a canvas photo moves the canvas');
    layer._canvas = false;
    assert.deepEqual(ctx.sharpEl(layer), { cls: '.ss-photo-img' });
});

test('a canvas that cannot be made is not a failure: the saver falls back to the plain picture', () => {
    const logs = [];
    const ctx = vm.createContext({
        canvasMode: true,
        DevLog: { log: m => logs.push(m) }
    });
    vm.runInContext(functionSource('canvasFallback'), ctx);
    ctx.canvasFallback('draw failed (no 2d context)');
    assert.equal(ctx.canvasMode, false);
    assert.match(logs[0], /draw failed \(no 2d context\); using the plain picture instead/);

    // the draw itself reports the two ways a TV can refuse
    const draw = vm.createContext({
        VIEW_W: 1920, VIEW_H: 1080, canvasScale: 1,
        photoCanvas: () => ({ style: {}, getContext: () => null })
    });
    vm.runInContext(functionSource('drawPhoto'), draw);
    assert.throws(() => draw.drawPhoto({ style: {} }, {}, 100, 100, false), /no 2d context/);
    const noCanvas = vm.createContext({ VIEW_W: 1920, VIEW_H: 1080, canvasScale: 1, photoCanvas: () => ({ style: {} }) });
    vm.runInContext(functionSource('drawPhoto'), noCanvas);
    assert.throws(() => noCanvas.drawPhoto({ style: {} }, {}, 100, 100, false), /no canvas/);
});

test('canvas mode is fixed when the saver opens, the draw is guarded, and a slow draw drops a mode', () => {
    assert.match(source, /var plain = on\.indexOf\('canvas-off'\) >= 0 \|\| on\.indexOf\('old-drift'\) >= 0 \|\| on\.indexOf\('old-photos'\) >= 0;\s*canvasSoft = !plain && on\.indexOf\('canvas-soft'\) >= 0;\s*canvasScale = plain \? 1 : \(on\.indexOf\('canvas-3x'\) >= 0 \? 3 : \(on\.indexOf\('canvas-2x'\) >= 0 \|\| canvasSoft \? 2 : 1\)\);\s*canvasMode = !plain;/);
    assert.match(source, /try \{\s*drawPhoto\(back, img, ow, oh, contain\);\s*viaCanvas = true;\s*\} catch \(e\) \{\s*releaseCanvas\(back\);\s*back\.classList\.remove\('ss-canvas'\);\s*canvasFallback\(/);
    assert.match(source, /if \(!viaCanvas\) \{\s*if \(imgEl\) imgEl\.src = url;/);
    assert.match(source, /if \(took > SLOW_DRAW_MS\) \{[\s\S]*?if \(canvasSoft\) \{\s*canvasSoft = false;[\s\S]*?canvasScale = canvasScale > 2 \? 2 : 1;/);
    assert.match(source, /Screen saver canvas: ' \+ drawn\.width/);
});

test('Lab passes the row to an action and no longer stacks a log listener per render', () => {
    const home = fs.readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
    assert.match(home, /activate: function \(item, el\) \{ if \(item && item\.run\) item\.run\(el\); \}/);
    assert.match(home, /if \(!labLogHooked\) \{\s*labLogHooked = true;\s*DevLog\.onLine\(paintLabLog\);/);
});

test('drift speed: every step is a leg of the photo interval times its factor, 30% slower than before', () => {
    const speeds = source.slice(source.indexOf('var PAN_SPEEDS'), source.indexOf('];', source.indexOf('var PAN_SPEEDS')));
    const factor = key => Number(speeds.match(new RegExp("key: '" + key + "'[^}]*factor: ([0-9.]+)"))[1]);
    assert.equal(factor('slow'), 2.2);
    assert.equal(factor('normal'), 1.3);
    assert.equal(factor('fast'), 0.65);
    // same spread as the original 1.7 / 1 / 0.5, all scaled by 1.3
    assert.ok(Math.abs(factor('slow') / factor('normal') - 1.7) < 0.01);
    assert.ok(Math.abs(factor('fast') / factor('normal') - 0.5) < 1e-9);
    // a 75 s photo interval now gives a 97.5 s leg at Normal
    const ctx = vm.createContext({
        rotating: () => true, photoEvery: () => ({ ms: 75000 }), HELD_LEG_MS: 90000,
        panSpeed: () => ({ factor: factor('normal') }), oldDrift: () => false
    });
    vm.runInContext(functionSource('legMs'), ctx);
    assert.equal(ctx.legMs(), 97500);
});

test('the "old-photos" switch skips the decode wait and the hidden-layer release, and implies the plain picture', () => {
    assert.match(source, /function whenDecoded\(img, done\) \{\s*if \(renderTestOn\(\)\.indexOf\('old-photos'\) >= 0\) \{\s*done\(\);\s*return;/);
    assert.match(source, /function releaseHidden\(layer\) \{\s*if \(renderTestOn\(\)\.indexOf\('old-photos'\) >= 0\) return;/);
    assert.match(source, /\['old-photos', 'photo changes the original way/);
});

test('the "old-drift" switch uses the plain picture, no whole-pixel steps and the original (1.3x faster) speed', () => {
    assert.match(source, /function stepPanOn\(\) \{\s*return !oldDrift\(\) && renderTestOn\(\)\.indexOf\('pixel-steps'\) >= 0;/);
    assert.match(source, /base \* panSpeed\(\)\.factor \/ \(oldDrift\(\) \? 1\.3 : 1\)/);
    assert.match(source, /\['old-drift', 'picture movement the original way/);
});

test('every photo uses the canvas by default, portrait ones drawn at the size of their largest zoom', () => {
    assert.match(source, /var wantCanvas = canvasMode && ow && oh;\s*back\.classList\.toggle\('ss-canvas', !!wantCanvas\);/);
    assert.match(css, /#screensaver \.ss-photo\.ss-canvas \.ss-photo-canvas \{ display: block; \}/);
    assert.match(css, /#screensaver \.ss-photo\.ss-canvas \.ss-photo-img \{ display: none; \}/);
    assert.doesNotMatch(source, /cap-layer|BIG_LAYER_PX|layerPixels|canvas-always/, 'the disproved size rule and layer cap are gone');
    const mk = (zoom, canvasScale = 1) => {
        const cv = { style: {}, getContext: () => ({ drawImage() {} }) };
        const ctx = vm.createContext({ VIEW_W: 1920, VIEW_H: 1080, canvasScale, canvasSoft: false, canvasFeather: false, canvasFeatherPx: 10, EDGE_FEATHER_PX: 10, photoCanvas: () => cv });
        vm.runInContext(functionSource('drawPhoto'), ctx);
        return { cv, draw: () => ctx.drawPhoto({ style: {}, _drift: { zoom } }, {}, 1440, 1920, true) };
    };
    // 1440x1920 fits to 810x1080; the source has 1.78x as many pixels as that
    let m = mk(1.5); m.draw();
    assert.deepEqual([m.cv.width, m.cv.height], [1215, 1620], 'zoom 1.5 -> backing 1.5x');
    m = mk(1.9); m.draw();
    assert.deepEqual([m.cv.width, m.cv.height], [1440, 1920], 'never more than the photo has');
    m = mk(1, 2); m.draw();
    assert.deepEqual([m.cv.width, m.cv.height], [1620, 2160], 'the 2x Lab mode still wins when larger');
});

test('portrait: the left and right edges fade out into the blurred fill, unless "hard-edges" is on', () => {
    const ops = [];
    const mk = feather => {
        const g = {
            drawImage: () => ops.push('draw'),
            createLinearGradient: (x0, y0, x1) => ({ x0, x1, addColorStop() {} }),
            fillRect: (x, y, w) => ops.push('fade@' + Math.round(x) + ':' + Math.round(w)),
            set globalCompositeOperation(v) { ops.push('op:' + v); }
        };
        const cv = { style: {}, getContext: () => g };
        const ctx = vm.createContext({ VIEW_W: 1920, VIEW_H: 1080, canvasScale: 1, canvasSoft: false, canvasFeather: feather, canvasFeatherPx: 10, EDGE_FEATHER_PX: 10, photoCanvas: () => cv });
        vm.runInContext(functionSource('drawPhoto'), ctx);
        ctx.drawPhoto({ style: {}, _drift: { zoom: 1.5 } }, {}, 1440, 1920, true);
        return cv;
    };
    const cv = mk(true);
    assert.deepEqual(ops, ['draw', 'op:destination-out', 'fade@0:15', 'fade@1200:15', 'op:source-over'], 'both edges, 10 px at 1.5x');
    assert.equal(cv.width, 1215);
    ops.length = 0;
    mk(false);
    assert.deepEqual(ops, ['draw'], 'hard edges: just the picture');
    ops.length = 0;
    const g = { drawImage: () => ops.push('draw') };
    const ctx = vm.createContext({ VIEW_W: 1920, VIEW_H: 1080, canvasScale: 1, canvasSoft: false, canvasFeather: true, canvasFeatherPx: 10, EDGE_FEATHER_PX: 10, photoCanvas: () => ({ style: {}, getContext: () => g }) });
    vm.runInContext(functionSource('drawPhoto'), ctx);
    ctx.drawPhoto({ style: { width: '2112px', height: '1188px' } }, {}, 3840, 2160, false);
    assert.deepEqual(ops, ['draw'], 'landscape is never feathered');
    assert.match(source, /canvasFeather = on\.indexOf\('hard-edges'\) < 0;/);
});

test('"narrow-edges" feathers 3 px instead of 10', () => {
    assert.match(source, /canvasFeatherPx = on\.indexOf\('narrow-edges'\) >= 0 \? NARROW_EDGE_PX : EDGE_FEATHER_PX;/);
    assert.match(source, /var NARROW_EDGE_PX = 3;/);
    assert.match(source, /Math\.min\(cv\.width \/ 4, canvasFeatherPx \* factor\)/);
});
