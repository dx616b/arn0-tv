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

function timers() {
    const map = new Map();
    let n = 0;
    return {
        setTimeout: fn => { map.set(++n, fn); return n; },
        clearTimeout: id => map.delete(id),
        fire: () => { const q = [...map.values()]; map.clear(); q.forEach(fn => fn()); },
        size: () => map.size
    };
}

test('a photo is revealed only after the TV has decoded it', async () => {
    const t = timers();
    const ctx = vm.createContext({ DECODE_MAX_MS: 1500, renderTestOn: () => [], setTimeout: t.setTimeout, clearTimeout: t.clearTimeout });
    vm.runInContext(functionSource('whenDecoded'), ctx);
    let finishDecode;
    const img = { decode: () => new Promise(resolve => { finishDecode = resolve; }) };
    let revealed = 0;
    ctx.whenDecoded(img, () => { revealed++; });
    assert.equal(revealed, 0, 'not while the decode is still running');
    finishDecode();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(revealed, 1);
    assert.equal(t.size(), 0, 'the safety timer is cleared');
    t.fire();
    assert.equal(revealed, 1, 'and never fires a second reveal');
});

test('a portrait layer waits for its blur image and decode, including the full-photo fallback', async () => {
    const t = timers();
    const ctx = vm.createContext({ DECODE_MAX_MS: 1500, renderTestOn: () => [], setTimeout: t.setTimeout, clearTimeout: t.clearTimeout });
    vm.runInContext(functionSource('whenDecoded'), ctx);
    vm.runInContext(functionSource('waitForLayerImage'), ctx);
    let finishDecode;
    const image = {
        complete: false, naturalWidth: 0, onload: null, onerror: null, _src: '',
        getAttribute: name => name === 'src' ? image._src : null,
        set src(value) { image._src = value; image.complete = false; image.naturalWidth = 0; },
        get src() { return image._src; },
        decode: () => new Promise(resolve => { finishDecode = resolve; })
    };
    let ready = 0;
    ctx.waitForLayerImage(image, 'portrait-thumb.jpg', 'portrait-full.jpg', () => { ready++; });
    assert.equal(image.src, 'portrait-thumb.jpg');
    image.onerror();
    assert.equal(image.src, 'portrait-full.jpg', 'a failed thumbnail falls back to the loaded full photo');
    image.complete = true;
    image.naturalWidth = 600;
    image.onload();
    assert.equal(ready, 0, 'not until the side-fill image has decoded');
    finishDecode();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(ready, 1);
    assert.equal(t.size(), 0);
});

test('portrait and landscape photo swaps use the same fixed 1-second crossfade', () => {
    assert.match(source, /var FADE_MS = 1000;/);
    assert.match(source, /var fadeMs = FADE_MS;/);
    assert.doesNotMatch(source, /PORTRAIT_FADE|photoFadeMs/);
    const css = fs.readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
    assert.match(css, /\.ss-photo \{[^}]*transition: opacity 1000ms linear;/);
});

test('portrait fade timing preserves an existing pan transition', () => {
    const ctx = vm.createContext({});
    vm.runInContext(functionSource('setOpacityFade'), ctx);
    const el = { style: { transition: 'transform 75000ms linear, opacity 2000ms linear' } };
    ctx.setOpacityFade(el, 2300);
    assert.equal(el.style.transition, 'transform 75000ms linear, opacity 2300ms linear');
});

test('photo swaps crossfade both layers while preserving landscape drift and portrait zoom', () => {
    const revealStart = source.indexOf('            function reveal() {');
    const revealEnd = source.indexOf('            function revealPrepared()', revealStart);
    for (const incomingPortrait of [false, true]) {
        for (const outgoingPortrait of [false, true]) {
            const makeLayer = portrait => ({
                style: { transition: portrait ? 'opacity 2000ms linear' : 'transform 60000ms linear' },
                sharp: { style: {}, offsetWidth: 1920 },
                classList: { contains: () => portrait }
            });
            const old = makeLayer(outgoingPortrait);
            const back = makeLayer(incomingPortrait);
            let released;
            const ctx = vm.createContext({
                open: true, token: 1, photoToken: 1, panResume: null, w: {},
                layers: [old, back], front: 0, back, old, contain: incomingPortrait,
                instantFirst: false, fadeMs: 1000,
                panSign: 1, paused: false, nextPanAt: 0,
                FADE_MS: 1000, ZOOM_LEG_FACTOR: 2,
                sharpEl: layer => layer.sharp, panOn: () => true,
                legMs: () => 60000, currentU: () => -1,
                panSpeed: () => ({ factor: 1 }), pose: () => 'translate3d(20px,0,0)',
                syncClockDrift: () => {},
                resetPan: layer => { layer.style.transition = 'none'; },
                releaseHidden: (layer, duration) => { released = { layer, duration }; },
                firstPhotoReady: () => {}
            });
            for (const name of ['runPanLeg', 'startPan', 'setOpacityFade']) {
                vm.runInContext(functionSource(name), ctx);
            }
            vm.runInContext(source.slice(revealStart, revealEnd), ctx);
            ctx.reveal();
            const label = `${outgoingPortrait ? 'portrait' : 'landscape'} to ${incomingPortrait ? 'portrait' : 'landscape'}`;
            assert.ok(back.style.transition.includes(`opacity ${ctx.fadeMs}ms linear`), label + ': incoming fades');
            assert.ok(old.style.transition.includes(`opacity ${ctx.fadeMs}ms linear`), label + ': outgoing fades');
            if (incomingPortrait) assert.equal(back.sharp.style.transition, 'transform 120000ms linear', label + ': zoom preserved');
            else assert.ok(back.style.transition.includes('transform 60000ms linear'), label + ': pan preserved');
            assert.equal(back.style.opacity, '1', label);
            assert.equal(old.style.opacity, '0', label);
            assert.equal(released.layer, old);
            assert.equal(released.duration, ctx.fadeMs);
        }
    }
});

test('portrait swaps wait for the sharp picture and side fill, then prime both before crossfading', () => {
    const start = source.indexOf('var swap = function');
    const end = source.indexOf('// EXIF re-measure', start);
    const swap = source.slice(start, end);
    assert.match(swap, /waitForLayerImage\(imgEl, url, null, done\)/);
    assert.match(swap, /waitForLayerImage\(blurEl, w\.thumb \|\| url, url, done\)/);
    assert.match(swap, /function revealPrepared\(\) \{[\s\S]*?if \(\(viaCanvas \|\| contain\) && !instantFirst\) \{[\s\S]*?back\.style\.opacity = '0\.01';[\s\S]*?afterPaint\(function \(paint\) \{[\s\S]*?setTimeout\(reveal, textureSettle\(back, paint\)\);/);
    assert.match(swap, /var pendingLayers = layerWaits\.length;[\s\S]*?if \(!pendingLayers\) revealPrepared\(\);/);
    assert.match(swap, /old\.style\.opacity = '0';\s*releaseHidden\(old, fadeMs\);\s*firstPhotoReady\(\);/);
});

test('a failed decode, a missing decode() and a stuck decode all still reveal, once', async () => {
    const t = timers();
    const ctx = vm.createContext({ DECODE_MAX_MS: 1500, renderTestOn: () => [], setTimeout: t.setTimeout, clearTimeout: t.clearTimeout });
    vm.runInContext(functionSource('whenDecoded'), ctx);

    let a = 0;
    ctx.whenDecoded({ decode: () => Promise.reject(new Error('EncodingError')) }, () => { a++; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(a, 1, 'rejected decode');

    let b = 0;
    ctx.whenDecoded({}, () => { b++; });
    assert.equal(b, 1, 'no decode(): reveal at once');

    let c = 0;
    ctx.whenDecoded({ decode: () => new Promise(() => {}) }, () => { c++; });
    assert.equal(c, 0);
    t.fire();
    assert.equal(c, 1, 'a decode that never settles cannot hold a photo change forever');
});

test('a hidden layer stops animating and drops its picture after the fade, unless it came back', () => {
    const t = timers();
    const attrs = new Set(['img-src', 'blur-src']);
    const makeEl = name => ({ style: {}, removeAttribute: a => attrs.delete(name + '-' + a), onerror: () => {} });
    const imgEl = makeEl('img');
    const blurEl = makeEl('blur');
    const layer = {
        style: { transition: 'transform 75000ms linear', transform: 'translate3d(40px,0,0)' },
        classList: { contains: () => false }, _leg: { dur: 1 }, _frozen: {}, _release: 0,
        querySelector: () => imgEl, querySelectorAll: () => [blurEl]
    };
    const sharp = { style: { transition: 'transform 9ms', transform: 'scale(1.2)' } };
    const ctx = vm.createContext({
        FADE_MS: 2000, renderTestOn: () => [], open: true, layers: [layer, {}], front: 1,
        sharpEl: () => sharp, stopStep: () => {}, releaseCanvas: () => {}, setTimeout: t.setTimeout, clearTimeout: t.clearTimeout
    });
    vm.runInContext(functionSource('releaseHidden'), ctx);

    ctx.releaseHidden(layer);
    assert.equal(layer.style.transition, 'transform 75000ms linear', 'untouched until the fade is over');
    t.fire();
    assert.equal(layer.style.transition, 'none');
    assert.equal(layer.style.transform, 'translate3d(0,0,0)');
    assert.equal(sharp.style.transition, 'none');
    assert.equal(layer._leg, null);
    assert.equal(attrs.has('img-src') || attrs.has('blur-src'), false, 'decoded picture released');

    // It became the visible layer again before the timer: leave it alone.
    const shown = { ...layer, style: { transition: 'x', transform: 'y' }, _release: 0 };
    ctx.layers = [shown, {}];
    ctx.front = 0;
    ctx.releaseHidden(shown);
    t.fire();
    assert.equal(shown.style.transition, 'x');
});

test('the Lab log names the file type, including when the extension is in the query', () => {
    const ctx = vm.createContext({});
    vm.runInContext(functionSource('photoKind'), ctx);
    assert.equal(ctx.photoKind('https://cdn.example/a/photo.JPG'), 'jpg');
    assert.equal(ctx.photoKind('https://www.bing.com/th?id=OHR.Moraine_1920x1080.jpg&rf=x'), 'jpg');
    assert.equal(ctx.photoKind('https://x/y.webp?w=1920'), 'webp');
    assert.equal(ctx.photoKind('https://immich/api/assets/1/thumbnail?size=fullsize'), 'image');
    assert.equal(ctx.photoKind(''), 'image');
});

test('every reveal goes through the decode wait, and the hidden layer is released after a swap', () => {
    assert.equal((source.match(/swap\(urls\[(?:ui|0)\], /g) || []).length, 4);
    assert.equal((source.match(/whenDecoded\(img, function \(\) \{ swap\(/g) || []).length, 4, 'no bare swap()');
    assert.match(source, /old\.style\.opacity = '0';\s*releaseHidden\(old, fadeMs\);/);
    assert.match(source, /clearTimeout\(back\._release\);/);
});
