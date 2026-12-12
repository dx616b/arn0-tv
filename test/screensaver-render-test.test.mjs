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

test('the only Lab switch is "plain picture instead of the canvas", and it becomes a class when on', () => {
    const f = setup(['canvas-off', 'no-backface', 'old-drift']);
    f.ctx.applyRenderTest();
    assert.deepEqual([...f.classes].sort(), ['rt-canvas-off'], 'unknown flags are ignored');
    assert.equal(f.ctx.canvasMode, false);
    assert.ok(f.logs.some(l => /render test: canvas-off$/.test(l)));
    f.ss.renderTest = [];
    f.ctx.applyRenderTest();
    assert.equal(f.classes.size, 0, 'each open starts clean');
    assert.equal(f.ctx.canvasMode, true);
});

test('the canvas is on unless the switch is on, and nothing is logged when no switch is on or the pref is bad', () => {
    for (const initial of [[], undefined, 'canvas-off', null, {}]) {
        const f = setup(initial);
        f.ctx.applyRenderTest();
        assert.equal(f.ctx.canvasMode, true);
        assert.equal(f.classes.size, 0);
        assert.equal(f.logs.length, 0);
    }
});

test('the Lab switch toggles, saves and relabels its own row; it is the only row', () => {
    const f = setup([]);
    const actions = [...f.ctx.renderTestActions()];
    assert.equal(actions.length, 1, 'one switch and nothing else');
    const plain = actions.find(a => /plain picture/.test(a.label));
    assert.match(plain.label, /off$/);
    const row = { textContent: '' };
    plain.run(row);
    assert.deepEqual([...f.ss.renderTest], ['canvas-off']);
    assert.match(row.textContent, /ON$/);
    assert.equal(f.saves(), 1);
    assert.ok(f.logs.some(l => /applies the next time the saver opens/.test(l)));
    plain.run(row);
    assert.deepEqual([...f.ss.renderTest], []);
    assert.match(row.textContent, /off$/);
});

test('existing canvas render preferences still apply, but the Lab test row is hidden', () => {
    assert.match(source, /applyRenderTest\(\);\s*var now = Date\.now\(\);|rootOpen\.classList\.remove\([^)]*\);\s*applyRenderTest\(\);/);
    assert.match(source, /actions: renderTestActions,/);
    assert.doesNotMatch(fs.readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8'), /Screensaver\.actions\(\)/);
    assert.match(fs.readFileSync(new URL('../src/js/prefs.js', import.meta.url), 'utf8'), /renderTest: \[\]/);
    assert.doesNotMatch(source, /pixel-steps|old-fade|old-photos|old-drift|hard-edges|canvas-2x|canvas-3x|canvas-soft|no-backface/, 'the diagnostic switches are gone');
    assert.doesNotMatch(css, /#screensaver\.rt-/);
});

test('canvas mode: photos are drawn with the same fit as the <img> they replace, and freed afterwards', () => {
    const calls = [];
    const canvases = [];
    const makeCanvas = () => {
        const cv = {
            width: -1, height: -1, className: '', style: {},
            getContext: () => ({
                set imageSmoothingQuality(v) { cv.quality = v; },
                drawImage: (...a) => calls.push(a),
                createLinearGradient: () => ({ addColorStop() {} }),
                fillRect() {}
            })
        };
        canvases.push(cv);
        return cv;
    };
    const ctx = vm.createContext({
        VIEW_W: 1920, VIEW_H: 1080, canvasMode: true, EDGE_FEATHER_PX: 0,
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
        VIEW_W: 1920, VIEW_H: 1080,
        photoCanvas: () => ({ style: {}, getContext: () => null })
    });
    vm.runInContext(functionSource('drawPhoto'), draw);
    assert.throws(() => draw.drawPhoto({ style: {} }, {}, 100, 100, false), /no 2d context/);
    const noCanvas = vm.createContext({ VIEW_W: 1920, VIEW_H: 1080, photoCanvas: () => ({ style: {} }) });
    vm.runInContext(functionSource('drawPhoto'), noCanvas);
    assert.throws(() => noCanvas.drawPhoto({ style: {} }, {}, 100, 100, false), /no canvas/);
});

test('canvas mode is fixed when the saver opens, the draw is guarded, and a slow draw falls back to the plain picture', () => {
    assert.match(source, /canvasMode = on\.indexOf\('canvas-off'\) < 0;/);
    assert.match(source, /try \{\s*drawPhoto\(back, img, ow, oh, contain\);\s*viaCanvas = true;\s*\} catch \(e\) \{\s*releaseCanvas\(back\);\s*back\.classList\.remove\('ss-canvas'\);\s*canvasFallback\(/);
    assert.match(source, /if \(!viaCanvas\) \{\s*if \(imgEl\) \{\s*layerWaits\.push\(function \(done\) \{ waitForLayerImage\(imgEl, url, null, done\); \}\);/);
    assert.match(source, /if \(took > SLOW_DRAW_MS\) canvasFallback\('slow \(' \+ took \+ ' ms\)'\);/);
    assert.match(source, /Screen saver canvas: ' \+ drawn\.width/);
});

test('Lab passes the row to an action and no longer stacks a log listener per render', () => {
    const home = fs.readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
    assert.match(home, /activate: function \(item, el\) \{ if \(item && item\.run\) item\.run\(el\); \}/);
    assert.match(home, /if \(!labLogHooked\) \{\s*labLogHooked = true;\s*DevLog\.onLine\(paintLabLog\);/);
});

test('all drift speeds stay fixed across photo intervals and rotation modes', () => {
    const speeds = source.slice(source.indexOf('var PAN_SPEEDS'), source.indexOf('];', source.indexOf('var PAN_SPEEDS')));
    const factor = key => Number(speeds.match(new RegExp("key: '" + key + "'[^}]*factor: ([0-9.]+)"))[1]);
    const baseline = Number(source.match(/var DRIFT_LEG_MS = ([0-9]+) \* 1000;/)[1]) * 1000;
    assert.equal(baseline, 90000);
    const zoomFactor = Number(source.match(/var ZOOM_LEG_FACTOR = ([0-9.]+);/)[1]);
    for (const [speed, duration] of [['slow', 153000], ['normal', 112500], ['fast', 45000]]) {
        for (const rotating of [false, true]) {
            for (const interval of [15000, 75000, 300000]) {
                const ctx = vm.createContext({
                    rotating: () => rotating, photoEvery: () => ({ ms: interval }),
                    DRIFT_LEG_MS: baseline, panSpeed: () => ({ factor: factor(speed) })
                });
                vm.runInContext(functionSource('legMs'), ctx);
                assert.equal(ctx.legMs(), duration, `${speed}, rotating=${rotating}, interval=${interval}`);
                assert.equal(Math.round(ctx.legMs() * zoomFactor), duration * 1.6, 'portrait zoom stays fixed too');
            }
        }
    }
});

test('portrait zoom resumes using the newly selected Drift speed', () => {
    assert.match(source, /speedFactor: leg\.speedFactor \|\| panSpeed\(\)\.factor/);
    assert.match(source, /speedFactor: fz\.speedFactor/);
    assert.match(source, /var timing = retimePanLeg\(fz\.flipIn, fz\.animIn, fz\.speedFactor\)/);
    assert.match(source, /var timing = retimePanLeg\(p\.flip, p\.anim, p\.speedFactor\)/);
});

test('every photo uses the canvas by default, portrait ones drawn at the size of their largest zoom', () => {
    assert.match(source, /var wantCanvas = canvasMode && ow && oh;\s*back\.classList\.toggle\('ss-canvas', !!wantCanvas\);/);
    assert.match(css, /#screensaver \.ss-photo\.ss-canvas \.ss-photo-canvas \{ display: block; \}/);
    assert.match(css, /#screensaver \.ss-photo\.ss-canvas \.ss-photo-img \{ display: none; \}/);
    const mk = zoom => {
        const cv = { style: {}, getContext: () => ({ drawImage() {}, createLinearGradient: () => ({ addColorStop() {} }), fillRect() {} }) };
        const ctx = vm.createContext({ VIEW_W: 1920, VIEW_H: 1080, EDGE_FEATHER_PX: 4, photoCanvas: () => cv });
        vm.runInContext(functionSource('drawPhoto'), ctx);
        return { cv, draw: () => ctx.drawPhoto({ style: {}, _drift: { zoom } }, {}, 1440, 1920, true) };
    };
    // 1440x1920 fits to 810x1080; the source has 1.78x as many pixels as that
    let m = mk(1.5); m.draw();
    assert.deepEqual([m.cv.width, m.cv.height], [1215, 1620], 'zoom 1.5 -> backing 1.5x');
    m = mk(1.9); m.draw();
    assert.deepEqual([m.cv.width, m.cv.height], [1440, 1920], 'never more than the photo has');
    m = mk(1); m.draw();
    assert.deepEqual([m.cv.width, m.cv.height], [810, 1080], 'no zoom, 1x');
});

test('portrait: the left and right edges fade out into the blurred fill over 4 px, landscape is never faded', () => {
    assert.match(source, /var EDGE_FEATHER_PX = 4;/);
    const ops = [];
    const g = {
        drawImage: () => ops.push('draw'),
        createLinearGradient: () => ({ addColorStop() {} }),
        fillRect: (x, y, w) => ops.push('fade@' + Math.round(x) + ':' + Math.round(w)),
        set globalCompositeOperation(v) { ops.push('op:' + v); }
    };
    const cv = { style: {}, getContext: () => g };
    const ctx = vm.createContext({ VIEW_W: 1920, VIEW_H: 1080, EDGE_FEATHER_PX: 4, photoCanvas: () => cv });
    vm.runInContext(functionSource('drawPhoto'), ctx);
    ctx.drawPhoto({ style: {}, _drift: { zoom: 1.5 } }, {}, 1440, 1920, true);
    assert.deepEqual(ops, ['draw', 'op:destination-out', 'fade@0:6', 'fade@1209:6', 'op:source-over'], 'both edges, 4 px at 1.5x');
    ops.length = 0;
    ctx.drawPhoto({ style: { width: '2112px', height: '1188px' } }, {}, 3840, 2160, false);
    assert.deepEqual(ops, ['draw']);
});
