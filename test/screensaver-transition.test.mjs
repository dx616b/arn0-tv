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

function fakeEl(extra = {}) {
    const classes = new Set(extra.hidden ? ['hidden'] : []);
    return {
        style: {}, offsetWidth: 1,
        classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
        ...extra
    };
}

function setup({ current = 'screensaver', dark = false, portrait = false, canvas = false } = {}) {
    const timers = new Map();
    let next = 0;
    const root = fakeEl({ hidden: true });
    const home = fakeEl({ hidden: true });
    const hints = fakeEl({ hidden: false, innerHTML: '<hint>' });
    const firstLayer = fakeEl();
    if (portrait) firstLayer.classList.add('contain');
    if (canvas) firstLayer.classList.add('ss-canvas');
    const log = [];
    const ctx = vm.createContext({
        CANVAS_TEXTURE_SETTLE_MS: 250, CANVAS_TEXTURE_FAST_SETTLE_MS: 200,
        PRIME_MS: 50, PAINT_WAIT_MAX_MS: 800,
        transitionTimer: 0, transitionDone: null, firstPhotoCb: null, layers: [firstLayer], front: 0, instantFirst: true,
        open: true, dark, chromeHidden: true, returnTo: 'home',
        shownKey: 'k', shownPhoto: {}, enterTimer: 0, clockFadeTimer: 0, providerFlashTimer: 0,
        directionDown: 3, advancing: true, paused: true, photoToken: 0, lastInput: 0,
        captionSub: 'x', lastMusicSig: 'x', lastMusicLine: 'x',
        $: id => (id === 'screensaver' ? root : id === 'home' ? home : id === 'hints' ? hints : null),
        setTimeout: (fn, ms) => { timers.set(++next, { fn, ms: ms || 0 }); return next; },
        clearTimeout: id => timers.delete(id),
        closeMenu: () => {}, freezePan: () => log.push('freeze'), capturePanResume: () => {},
        syncHomeFromSaver: () => log.push('sync'), clearPeeks: () => {},
        teardownVisuals: () => log.push('teardown'),
        UI: { current: () => ctx.__current, show: (name, opts) => {
            if (opts.keepVisible === 'screensaver') {
                assert.equal(root.classList.contains('hidden'), false, 'saver is mounted before Home renders');
                assert.equal(root.classList.contains('ss-fading'), true, 'saver is raised before Home renders');
                assert.equal(root.style.opacity, '1', 'saver is opaque before Home renders');
            }
            ctx.__current = name;
            ctx.__showOpts = opts;
            log.push('show:' + name);
        } }
    });
    ctx.__current = current;
    ctx.window = ctx;
    const names = ['settleTransition', 'clearFade', 'afterFirstPhoto',
        'firstPhotoReady', 'afterPaint', 'textureSettle', 'cutIn', 'close'];
    for (const name of names) vm.runInContext(functionSource(name), ctx);
    const fire = (maxMs = Infinity) => {
        const q = [...timers].filter(([, v]) => v.ms <= maxMs);
        q.forEach(([id]) => timers.delete(id));
        q.forEach(([, v]) => v.fn());
    };
    return { ctx, root, home, hints, log, timers, fire };
}

test('texture wait shortens only after fast stable frames; uncertain paints keep the safe delay', () => {
    const ctx = vm.createContext({
        CANVAS_TEXTURE_SETTLE_MS: 250,
        CANVAS_TEXTURE_FAST_SETTLE_MS: 200
    });
    vm.runInContext(functionSource('textureSettle'), ctx);
    const canvas = { classList: { contains: name => name === 'ss-canvas' } };
    const image = { classList: { contains: () => false } };
    assert.equal(ctx.textureSettle(canvas, { stable: true, frameMs: 16 }), 200);
    assert.equal(ctx.textureSettle(canvas, { stable: true, frameMs: 21 }), 250);
    assert.equal(ctx.textureSettle(canvas, { stable: false, frameMs: 16 }), 250);
    assert.equal(ctx.textureSettle(canvas, null), 250);
    assert.equal(ctx.textureSettle(image, { stable: true, frameMs: 16 }), 0);
});

test('afterPaint reports stable frame timing for the adaptive texture wait', () => {
    const frames = [];
    const ctx = vm.createContext({ requestAnimationFrame: cb => frames.push(cb) });
    vm.runInContext(functionSource('afterPaint'), ctx);
    let paint = null;
    ctx.afterPaint(value => { paint = value; });
    [10, 26, 42, 58].forEach(time => frames.shift()(time));
    assert.deepEqual({ ...paint }, { stable: true, frameMs: 16 });
});

test('opening waits for the rendered photo, then cuts from Home to the saver', () => {
    const f = setup({ canvas: true });
    f.ctx.cutIn('home', '<hint>');
    assert.equal(f.home.classList.contains('hidden'), false, 'the view being left stays visible underneath');
    assert.equal(f.root.style.opacity, '0', 'the saver is invisible, not fading');
    assert.equal(f.root.classList.contains('ss-fading'), false, 'the saver is not raised before its photo is ready');
    assert.equal(f.home.style.opacity, undefined, 'Home is never faded; the saver covers it');
    f.ctx.firstPhotoReady();
    assert.equal(f.root.classList.contains('ss-fading'), true, 'raised above Home while it fades');
    assert.equal(f.root.style.opacity, '0.01', 'barely visible first, so the TV paints the layer before the fade');
    f.fire(50); // first paint; then allow the TV texture upload time
    assert.equal(f.root.style.opacity, '0.01');
    f.fire(250);
    assert.equal(f.root.style.opacity, '', 'the saver is now fully visible without an opacity animation');
    assert.equal(f.home.classList.contains('hidden'), true, 'Home is cut away only after the photo rendered');
    assert.equal(f.hints.classList.contains('hidden'), true, 'remote hints are cut with Home');
});

test('the cut hides Home and hints, then restores the saver stacking level', () => {
    const f = setup();
    f.ctx.cutIn('home', '<hint>');
    f.ctx.firstPhotoReady();
    f.fire(50);
    f.fire();
    assert.equal(f.home.classList.contains('hidden'), true);
    assert.equal(f.hints.classList.contains('hidden'), true, 'the saver shows no hints');
    assert.equal(f.root.classList.contains('ss-fading'), false);
    for (const el of [f.root, f.hints]) {
        assert.equal(el.style.opacity, '');
        assert.equal(el.style.transition, '');
    }
});

test('a slow first portrait keeps Home visible instead of exposing the saver background', () => {
    const f = setup();
    f.ctx.cutIn('home', '');
    assert.equal(f.root.classList.contains('ss-fading'), false);
    assert.equal(f.root.style.opacity, '0');
    assert.equal(f.timers.size, 0, 'there is no timeout that can reveal the empty saver early');
    f.fire();
    assert.equal(f.root.classList.contains('ss-fading'), false);
    f.ctx.firstPhotoReady();
    assert.equal(f.root.classList.contains('ss-fading'), true);
});

test('opening waits for the TV texture upload, then cuts without an opacity animation', () => {
    for (const options of [{ portrait: true }, { canvas: true }]) {
        const f = setup(options);
        f.ctx.cutIn('home', '');
        f.ctx.firstPhotoReady();
        assert.equal(f.home.classList.contains('hidden'), false);
        assert.equal(f.root.style.opacity, '0.01');
        f.fire(50); // painted the nearly invisible photo layer
        assert.equal(f.root.style.opacity, '0.01', 'Home stays while the TV uploads the canvas texture');
        f.fire(249);
        assert.equal(f.root.style.opacity, '0.01');
        f.fire(250);
        assert.equal(f.root.style.opacity, '', 'the saver is fully visible after the cut');
        assert.equal(f.home.classList.contains('hidden'), true);
    }
});

test('opening paint timeout makes a full-opacity cut rather than hiding Home under a transparent saver', () => {
    const f = setup({ canvas: true });
    f.ctx.requestAnimationFrame = () => 1; // simulate a TV that never delivers the paint callback
    f.ctx.cutIn('home', '');
    f.ctx.firstPhotoReady();
    f.fire(1050);
    assert.equal(f.root.style.opacity, '', 'the saver is fully visible');
    assert.equal(f.root.style.transition, '', 'no opacity animation is running');
    assert.equal(f.home.classList.contains('hidden'), true, 'Home is cut away with the rendered saver');
    assert.equal(f.log.includes('teardown'), false);
});

test('closing before the first photo is ready leaves nothing half-done', () => {
    const f = setup();
    f.ctx.cutIn('home', '<hint>');
    f.ctx.close();
    assert.equal(f.ctx.firstPhotoCb, null, 'the pending fade will never start');
    assert.equal(f.root.classList.contains('ss-fading'), false, 'and no closing fade either: nothing was shown');
    assert.equal(f.root.style.opacity, '', 'the saver is never flashed up over Home');
    assert.equal(f.log.includes('teardown'), true, 'torn down at once');
    f.fire();
    assert.equal(f.ctx.open, false);
    assert.equal(f.root.style.opacity, '');
});

test('the left view stays if it became current again before the fade ended', () => {
    const f = setup();
    f.ctx.cutIn('home', '');
    f.ctx.firstPhotoReady();
    f.ctx.__current = 'home';
    f.fire(50);
    f.fire();
    assert.equal(f.home.classList.contains('hidden'), false);
});

test('closing keeps the saver mounted until Home is painted, then cuts back instantly', () => {
    const f = setup({ canvas: true });
    f.ctx.close();
    assert.deepEqual([...f.log].filter(x => x.startsWith('show')), ['show:home']);
    assert.equal(f.ctx.__showOpts.keepVisible, 'screensaver', 'the saver stays mounted as the outgoing surface');
    assert.equal(f.log.includes('teardown'), false, 'photos, clock and text stay put during the fade');
    assert.equal(f.root.classList.contains('hidden'), false, 'saver still showing on top of Home');
    assert.equal(f.root.classList.contains('ss-fading'), true, 'raised above Home while it fades');
    assert.equal(f.root.style.opacity, '1', 'stays opaque while Home is painted underneath');
    f.fire(50);   // Home is painted under the saver; keep its texture in place too.
    assert.equal(f.root.style.opacity, '1');
    f.fire(249);
    assert.equal(f.root.style.opacity, '1', 'the saver stays up during the compositor settle');
    f.fire(250);
    assert.equal(f.root.classList.contains('hidden'), true, 'the saver is removed in one step after Home paints');
    assert.equal(f.root.style.transition, '');
    assert.equal(f.home.style.opacity, undefined, 'Home is never faded');
    assert.equal(f.hints.style.opacity, '');
    assert.equal(f.root.classList.contains('ss-fading'), false);
    assert.equal(f.log.includes('teardown'), true);
    assert.equal(f.ctx.open, false);
});

test('closing paint timeout cuts back cleanly instead of leaving a partial saver', () => {
    const f = setup({ canvas: true });
    f.ctx.requestAnimationFrame = () => 1; // simulate a TV that never delivers the paint callback
    f.ctx.close();
    f.fire(1050);
    assert.equal(f.root.classList.contains('hidden'), true, 'the saver is cut away at full opacity');
    assert.equal(f.root.style.transition, '');
    assert.equal(f.log.includes('teardown'), true, 'textures are released after the cut');
});

test('closing from the black screen stays instant, so the photo cannot flash back', () => {
    const f = setup({ dark: true });
    f.ctx.close();
    assert.equal(f.log.includes('teardown'), true, 'torn down at once');
    assert.equal(f.timers.size, 0, 'no fade scheduled');
    assert.equal(f.root.classList.contains('hidden'), true);
});

test('the cut waits for the first photo: the saver asks for it before loading the photo', () => {
    // cutIn registers the wait before showPhoto() runs, and every way a first photo ends reports it
    assert.match(source, /UI\.show\('screensaver', \{ keepVisible: returnTo \}\);\s*cutIn\(returnTo, hintsHtml\);[\s\S]*?showPhoto\(w\);/);
    assert.match(source, /releaseHidden\(old, fadeMs\);\s*firstPhotoReady\(\);/);
    assert.match(source, /nextPanAt = 0;\s*firstPhotoReady\(\);\s*return;/, 'no photo at all');
    assert.match(source, /if \(window\.KeepAwake\) KeepAwake\.start\(\);\s*var hintsBar/);
});

test('the first photo after opening is not faded up from dark, and the flag is reset on close', () => {
    assert.match(source, /instantFirst = true;[\s\S]*?UI\.show\('screensaver', \{ keepVisible: returnTo \}\);/);
    assert.match(source, /if \(instantFirst && contain\) \{/);
    const f = setup();
    f.ctx.close();
    assert.equal(f.ctx.instantFirst, false);
});

test('during a handoff the saver is raised above Home\'s levels, below hints, tour card and toast', () => {
    const z = sel => Number(css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{[^}]*z-index: (\\d+)'))[1]);
    const header = Number(css.match(/\.clock-main,\s*\.home-weather \{[^}]*z-index: (\d+)/)[1]);
    assert.ok(z('#screensaver.ss-fading') > header, 'above the clock and weather it must cover');
    assert.ok(z('#screensaver.ss-fading') < z('.hints'));
    assert.ok(z('#screensaver.ss-fading') < z('.guide'));
    assert.ok(z('#screensaver.ss-fading') < z('#toast'));
    assert.match(css, /#screensaver\.ss-fading \{[^}]*will-change: opacity/);
});

test('Home and saver handoffs are hard cuts, and the opening waits for a rendered image', () => {
    assert.doesNotMatch(source, /TRANSITION_MS|function fadeEl|crossfadeIn/);
    assert.match(source, /function cutIn\(/);
    assert.match(source, /var CANVAS_TEXTURE_SETTLE_MS = 250;/);
    assert.match(source, /var CANVAS_TEXTURE_FAST_SETTLE_MS = 200;/);
    assert.doesNotMatch(source, /FIRST_PHOTO_MAX_MS|firstPhotoTimer/);
});
