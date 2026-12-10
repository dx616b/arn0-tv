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
        classList: {
            add: c => classes.add(c),
            remove: (...names) => names.forEach(c => classes.delete(c)),
            contains: c => classes.has(c)
        },
        ...extra
    };
}

function setup({ current = 'screensaver', dark = false } = {}) {
    const timers = new Map();
    let next = 0;
    let frame = 0;
    const root = fakeEl({ hidden: true });
    const home = fakeEl({ hidden: true });
    const hints = fakeEl({ hidden: false, innerHTML: '<hint>' });
    const log = [];
    const ctx = vm.createContext({
        TRANSITION_MS: 150, PRIME_MS: 50, PAINT_WAIT_MAX_MS: 800,
        transitionTimer: 0, transitionDone: null, screenIsOff: false, instantFirst: true,
        open: true, dark, chromeHidden: true, returnTo: 'home',
        shownKey: 'k', shownPhoto: {}, enterTimer: 0, clockFadeTimer: 0, providerFlashTimer: 0,
        directionDown: 3, advancing: true, paused: true, photoToken: 0, lastInput: 0,
        captionSub: 'x', lastMusicSig: 'x', lastMusicLine: 'x',
        $: id => (id === 'screensaver' ? root : id === 'home' ? home : id === 'hints' ? hints : null),
        requestAnimationFrame: fn => fn(++frame * 16),
        setTimeout: (fn, ms) => { timers.set(++next, { fn, ms: ms || 0 }); return next; },
        clearTimeout: id => timers.delete(id),
        closeMenu: () => {}, freezePan: () => log.push('freeze'), capturePanResume: () => {},
        syncHomeFromSaver: () => log.push('sync'), clearPeeks: () => {},
        teardownVisuals: () => log.push('teardown'),
        UI: { current: () => ctx.__current, show: name => { ctx.__current = name; log.push('show:' + name); } }
    });
    ctx.__current = current;
    ctx.window = ctx;
    const names = ['settleTransition', 'fadeEl', 'clearFade', 'afterPaint', 'revealSaverPhoto', 'crossfadeIn', 'close'];
    for (const name of names) vm.runInContext(functionSource(name), ctx);
    const fire = (maxMs = Infinity) => {
        const q = [...timers].filter(([, v]) => v.ms <= maxMs);
        q.forEach(([id]) => timers.delete(id));
        q.forEach(([, v]) => v.fn());
    };
    return { ctx, root, home, hints, log, timers, fire };
}

test('opening fades only the foreground over the existing Home wallpaper; it does not wait for a second photo', () => {
    const f = setup();
    f.ctx.crossfadeIn('home', '<hint>');
    assert.equal(f.home.classList.contains('hidden'), false, 'Home remains underneath while the foreground fades');
    assert.equal(f.root.classList.contains('ss-opening'), true, 'transparent saver lets the Home wallpaper show through');
    assert.equal(f.root.classList.contains('ss-fading'), true);
    assert.equal(f.root.style.opacity, '1', 'the saver foreground fade starts immediately after a paint');
    assert.equal(f.root.style.transition, 'opacity 150ms linear');
    assert.equal(f.home.style.opacity, undefined, 'Home itself is not faded; its wallpaper remains behind');
    assert.equal(f.hints.style.opacity, '0');
});

test('the existing wallpaper stays visible until the saver photo is painted, then the saver owns the background', () => {
    const f = setup();
    f.ctx.crossfadeIn('home', '');
    assert.equal(f.root.classList.contains('ss-opening'), true);
    f.ctx.revealSaverPhoto();
    assert.equal(f.root.classList.contains('ss-opening'), false);
    f.fire();
    assert.equal(f.home.classList.contains('hidden'), true);
});

test('if no saver photo arrives, the Home wallpaper stays underneath instead of exposing a black surface', () => {
    const f = setup();
    f.ctx.crossfadeIn('home', '');
    f.fire(); // finish the foreground fade
    assert.equal(f.home.classList.contains('hidden'), true);
    assert.equal(f.root.classList.contains('ss-opening'), true, 'no photo means keep the shared wallpaper as fallback');
});

test('the saver background and photo layer are transparent only during the shared-wallpaper handoff', () => {
    assert.match(css, /#screensaver\.ss-opening,\s*#screensaver\.ss-opening \.ss-photo \{ background: transparent; \}/);
    assert.match(source, /root\.classList\.add\('ss-opening'\);[\s\S]*?root\.classList\.add\('ss-fading'\);/);
    assert.match(source, /function revealSaverPhoto\(\) \{\s*afterPaint\(function \(\) \{[\s\S]*?root\.classList\.remove\('ss-opening'\);/);
});

test('closing returns Home over the same background and cleans up the overlay classes', () => {
    const f = setup();
    f.root.classList.add('ss-opening');
    f.ctx.close();
    assert.deepEqual([...f.log].filter(x => x.startsWith('show')), ['show:home']);
    assert.equal(f.log.includes('teardown'), false, 'photos/text remain through the close fade');
    assert.equal(f.root.classList.contains('hidden'), false);
    assert.equal(f.root.classList.contains('ss-fading'), true);
    f.fire();
    assert.equal(f.root.classList.contains('hidden'), true);
    assert.equal(f.root.classList.contains('ss-fading'), false);
    assert.equal(f.root.classList.contains('ss-opening'), false);
    assert.equal(f.log.includes('teardown'), true);
});

test('closing from black stays instant', () => {
    const f = setup({ dark: true });
    f.ctx.close();
    assert.equal(f.log.includes('teardown'), true);
    assert.equal(f.timers.size, 0);
    assert.equal(f.root.classList.contains('hidden'), true);
});

test('the 150 ms single-surface foreground fade remains above Home UI and below overlays', () => {
    const z = sel => Number(css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{[^}]*z-index: (\\d+)'))[1]);
    const header = Number(css.match(/\.clock-main,\s*\.home-weather \{[^}]*z-index: (\d+)/)[1]);
    assert.ok(z('#screensaver.ss-fading') > header);
    assert.ok(z('#screensaver.ss-fading') < z('.hints'));
    assert.ok(z('#screensaver.ss-fading') < z('.guide'));
    assert.ok(z('#screensaver.ss-fading') < z('#toast'));
    assert.match(source, /var TRANSITION_MS = 150;/);
});
