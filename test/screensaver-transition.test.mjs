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
        TRANSITION_MS: 140,
        transitionTimer: 0, transitionDone: null, instantFirst: true,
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
    for (const name of ['settleTransition', 'runTransition', 'fadeEl', 'clearFade', 'crossfadeIn', 'close']) {
        vm.runInContext(functionSource(name), ctx);
    }
    const fire = () => { const q = [...timers.values()]; timers.clear(); q.forEach(fn => fn()); };
    return { ctx, root, home, hints, log, timers, fire };
}

test('opening fades the saver in and Home and its hints out together, then hides Home', () => {
    const f = setup();
    f.ctx.crossfadeIn('home', '<hint>');
    assert.equal(f.home.classList.contains('hidden'), false, 'the view being left stays visible underneath');
    assert.equal(f.root.style.opacity, '1');
    assert.equal(f.home.style.opacity, '0', 'Home fades itself, so its clock and weather cannot outlast it');
    assert.equal(f.hints.style.opacity, '0');
    for (const el of [f.root, f.home, f.hints]) assert.equal(el.style.transition, 'opacity 140ms linear');
    f.fire();
    assert.equal(f.home.classList.contains('hidden'), true, 'hidden once the fade is over');
    assert.equal(f.hints.classList.contains('hidden'), true, 'the saver shows no hints');
    for (const el of [f.root, f.home, f.hints]) {
        assert.equal(el.style.opacity, '');
        assert.equal(el.style.transition, '');
    }
});

test('the left view stays if it became current again before the fade ended', () => {
    const f = setup();
    f.ctx.crossfadeIn('home');
    f.ctx.__current = 'home';
    f.fire();
    assert.equal(f.home.classList.contains('hidden'), false);
});

test('closing shows Home first, fades the saver out, and only then releases the photos', () => {
    const f = setup();
    f.ctx.close();
    assert.deepEqual([...f.log].filter(x => x.startsWith('show')), ['show:home']);
    assert.equal(f.log.includes('teardown'), false, 'photos, clock and text stay put during the fade');
    assert.equal(f.root.classList.contains('hidden'), false, 'saver still showing on top of Home');
    assert.equal(f.root.style.opacity, '0');
    assert.equal(f.home.style.opacity, '1', 'Home fades in as a whole, header included');
    assert.equal(f.hints.style.opacity, '1');
    for (const el of [f.root, f.home, f.hints]) assert.equal(el.style.transition, 'opacity 140ms linear');
    f.fire();
    assert.equal(f.root.classList.contains('hidden'), true);
    for (const el of [f.root, f.home, f.hints]) assert.equal(el.style.opacity, '');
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

test('the crossfade is quick: 140 ms in the real source', () => {
    assert.match(source, /var TRANSITION_MS = 140;/);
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

test('the first photo after opening is not faded up from dark, and the flag is reset on close', () => {
    assert.match(source, /instantFirst = true;[\s\S]*?UI\.show\('screensaver'\);\s*crossfadeIn\(returnTo, hintsHtml\);/);
    assert.match(source, /if \(instantFirst && contain\) \{/);
    const f = setup();
    f.ctx.close();
    assert.equal(f.ctx.instantFirst, false);
});
