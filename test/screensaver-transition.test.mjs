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

function setup({ current = 'screensaver', dark = false } = {}) {
    const timers = new Map();
    let next = 0;
    const root = fakeEl({ hidden: true });
    const home = fakeEl({ hidden: true });
    const hints = fakeEl({ hidden: false, innerHTML: '<hint>' });
    const log = [];
    const ctx = vm.createContext({
        TRANSITION_MS: 150, FIRST_PHOTO_MAX_MS: 900,
        transitionTimer: 0, transitionDone: null, firstPhotoCb: null, firstPhotoTimer: 0, instantFirst: true,
        open: true, dark, chromeHidden: true, returnTo: 'home',
        shownKey: 'k', shownPhoto: {}, enterTimer: 0, clockFadeTimer: 0, providerFlashTimer: 0,
        directionDown: 3, advancing: true, paused: true, photoToken: 0, lastInput: 0,
        captionSub: 'x', lastMusicSig: 'x', lastMusicLine: 'x',
        $: id => (id === 'screensaver' ? root : id === 'home' ? home : id === 'hints' ? hints : null),
        setTimeout: fn => { timers.set(++next, fn); return next; },
        clearTimeout: id => timers.delete(id),
        closeMenu: () => {}, freezePan: () => log.push('freeze'), capturePanResume: () => {},
        syncHomeFromSaver: () => log.push('sync'), clearPeeks: () => {},
        teardownVisuals: () => log.push('teardown'),
        UI: { current: () => ctx.__current, show: name => { ctx.__current = name; log.push('show:' + name); } }
    });
    ctx.__current = current;
    ctx.window = ctx;
    const names = ['settleTransition', 'runTransition', 'fadeEl', 'clearFade', 'afterFirstPhoto',
        'firstPhotoReady', 'crossfadeIn', 'close'];
    for (const name of names) vm.runInContext(functionSource(name), ctx);
    const fire = () => { const q = [...timers.values()]; timers.clear(); q.forEach(fn => fn()); };
    return { ctx, root, home, hints, log, timers, fire };
}

test('opening waits for the first photo: Home stays put and the saver stays invisible until it is ready', () => {
    const f = setup();
    f.ctx.crossfadeIn('home', '<hint>');
    assert.equal(f.home.classList.contains('hidden'), false, 'the view being left stays visible underneath');
    assert.equal(f.root.style.opacity, '0', 'the saver is invisible, not fading');
    assert.equal(f.root.classList.contains('ss-fading'), false, 'no fade has started');
    assert.equal(f.home.style.opacity, undefined, 'Home is never faded; the saver covers it');
    f.ctx.firstPhotoReady();
    assert.equal(f.root.classList.contains('ss-fading'), true, 'raised above Home while it fades');
    assert.equal(f.root.style.opacity, '1');
    assert.equal(f.root.style.transition, 'opacity 150ms linear');
    assert.equal(f.hints.style.opacity, '0', 'the remote hints fade with it');
    assert.equal(f.home.style.opacity, undefined);
});

test('the fade ends by hiding Home and the hints, and lowering the saver again', () => {
    const f = setup();
    f.ctx.crossfadeIn('home', '<hint>');
    f.ctx.firstPhotoReady();
    f.fire();
    assert.equal(f.home.classList.contains('hidden'), true);
    assert.equal(f.hints.classList.contains('hidden'), true, 'the saver shows no hints');
    assert.equal(f.root.classList.contains('ss-fading'), false);
    for (const el of [f.root, f.hints]) {
        assert.equal(el.style.opacity, '');
        assert.equal(el.style.transition, '');
    }
});

test('the wait for the first photo is capped, so a slow or failing photo cannot hold the saver back', () => {
    const f = setup();
    f.ctx.crossfadeIn('home', '');
    assert.equal(f.root.classList.contains('ss-fading'), false);
    f.fire();   // the cap fires: fade starts without a photo
    assert.equal(f.root.classList.contains('ss-fading'), true);
    assert.equal(f.root.style.opacity, '1');
});

test('closing before the first photo is ready leaves nothing half-done', () => {
    const f = setup();
    f.ctx.crossfadeIn('home', '<hint>');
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
    f.ctx.crossfadeIn('home', '');
    f.ctx.firstPhotoReady();
    f.ctx.__current = 'home';
    f.fire();
    assert.equal(f.home.classList.contains('hidden'), false);
});

test('closing shows Home first, fades the saver out over it, and only then releases the photos', () => {
    const f = setup();
    f.ctx.close();
    assert.deepEqual([...f.log].filter(x => x.startsWith('show')), ['show:home']);
    assert.equal(f.log.includes('teardown'), false, 'photos, clock and text stay put during the fade');
    assert.equal(f.root.classList.contains('hidden'), false, 'saver still showing on top of Home');
    assert.equal(f.root.classList.contains('ss-fading'), true, 'raised above Home while it fades');
    assert.equal(f.root.style.opacity, '0');
    assert.equal(f.root.style.transition, 'opacity 150ms linear');
    assert.equal(f.home.style.opacity, undefined, 'Home is not faded, only the saver is');
    assert.equal(f.hints.style.opacity, '1');
    f.fire();
    assert.equal(f.root.classList.contains('hidden'), true);
    assert.equal(f.root.classList.contains('ss-fading'), false);
    for (const el of [f.root, f.hints]) assert.equal(el.style.opacity, '');
    assert.equal(f.log.includes('teardown'), true);
    assert.equal(f.ctx.open, false);
});

test('closing from the black screen stays instant, so the photo cannot flash back', () => {
    const f = setup({ dark: true });
    f.ctx.close();
    assert.equal(f.log.includes('teardown'), true, 'torn down at once');
    assert.equal(f.timers.size, 0, 'no fade scheduled');
    assert.equal(f.root.classList.contains('hidden'), true);
});

test('a second transition completes the first at once instead of stacking', () => {
    const f = setup();
    f.ctx.close();
    assert.equal(f.log.includes('teardown'), false);
    f.ctx.runTransition(() => f.log.push('second'));
    assert.equal(f.log.includes('teardown'), true, 'the closing fade was finished first');
    f.fire();
    assert.equal(f.log.includes('second'), true);
});

test('the fade only starts after the first photo is drawn: the saver asks for it before loading the photo', () => {
    // crossfadeIn registers the wait before showPhoto() runs, and every way a first photo ends reports it
    assert.match(source, /UI\.show\('screensaver'\);\s*crossfadeIn\(returnTo, hintsHtml\);[\s\S]*?showPhoto\(w\);/);
    assert.match(source, /releaseHidden\(old\);\s*firstPhotoReady\(\);/);
    assert.match(source, /nextPanAt = 0;\s*firstPhotoReady\(\);\s*return;/, 'no photo at all');
    assert.match(source, /if \(window\.KeepAwake\) KeepAwake\.start\(\);\s*var hintsBar/);
});

test('the first photo after opening is not faded up from dark, and the flag is reset on close', () => {
    assert.match(source, /instantFirst = true;[\s\S]*?UI\.show\('screensaver'\);/);
    assert.match(source, /if \(instantFirst && contain\) \{/);
    const f = setup();
    f.ctx.close();
    assert.equal(f.ctx.instantFirst, false);
});

test('while fading the saver is raised above Home\'s own levels, but stays below hints, tour card and toast', () => {
    const z = sel => Number(css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{[^}]*z-index: (\\d+)'))[1]);
    const header = Number(css.match(/\.clock-main,\s*\.home-weather \{[^}]*z-index: (\d+)/)[1]);
    assert.ok(z('#screensaver.ss-fading') > header, 'above the clock and weather it must cover');
    assert.ok(z('#screensaver.ss-fading') < z('.hints'));
    assert.ok(z('#screensaver.ss-fading') < z('.guide'));
    assert.ok(z('#screensaver.ss-fading') < z('#toast'));
    assert.match(css, /#screensaver\.ss-fading \{[^}]*will-change: opacity/);
});

test('the crossfade is quick: 150 ms in the real source', () => {
    assert.match(source, /var TRANSITION_MS = 150;/);
    assert.match(source, /var FIRST_PHOTO_MAX_MS = 900;/);
});
