import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/screensaver.js', import.meta.url), 'utf8');

function functionSource(name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end);
}

test('clock uses its own boundary and speed, sharing only photo direction', () => {
    const ctx = vm.createContext({
        CLOCK_DRIFT_MAX: 48, CLOCK_DRIFT_PX_PER_SECOND: 2,
        driftOf: layer => layer.drift
    });
    vm.runInContext(functionSource('clockTarget') + '\n' + functionSource('clockTravelMs'), ctx);
    const landscape = { drift: { coverX: 180 }, classList: { contains: () => false } };
    assert.equal(ctx.clockTarget(landscape, -1, 1, 0), 48);
    assert.equal(ctx.clockTarget(landscape, 1, -1, 48), -48);
    assert.equal(ctx.clockTravelMs(-48, 48), 48000);
    assert.equal(ctx.clockTravelMs(48, 48), 0);
    landscape.drift.coverX = 10;
    assert.equal(ctx.clockTarget(landscape, -1, 1, 0), 48);
    const portrait = { drift: { containX: 300 }, classList: { contains: () => true } };
    assert.equal(ctx.clockTarget(portrait, -1, 1, -48), 48);
    assert.equal(ctx.clockTarget(portrait, 1, -1, 48), -48);
    portrait.drift.containX = 0;
    assert.equal(ctx.clockTarget(portrait, -1, 1, 12), 12);
});

test('parked clock does not force layout or repeatedly rewrite its pose', () => {
    let writes = 0;
    const values = {};
    const style = new Proxy(values, {
        set(target, key, value) { writes++; target[key] = value; return true; }
    });
    const clock = {
        style,
        get offsetWidth() { throw new Error('parking the clock must not force layout'); }
    };
    const ctx = vm.createContext({ CLOCK_FADE_MS: 900, $: () => clock });
    vm.runInContext(functionSource('setClockTransition') + '\n' + functionSource('clockHome'), ctx);
    ctx.clockHome();
    assert.equal(writes, 2);
    ctx.clockHome();
    assert.equal(writes, 2);
});

test('clock starts at its own pose even while text is visible', () => {
    const writes = [];
    const clock = {
        style: new Proxy({}, {
            set(target, key, value) { writes.push([key, value]); target[key] = value; return true; }
        }),
        offsetWidth: 400
    };
    const layer = { drift: { coverX: 180 }, classList: { contains: () => false } };
    const ctx = vm.createContext({
        CLOCK_DRIFT_MAX: 48, CLOCK_DRIFT_PX_PER_SECOND: 2, CLOCK_FADE_MS: 900, clockLeg: null,
        open: true, chromeHidden: false, dark: false,
        layers: [layer], front: 0,
        $: () => clock, panOn: () => true,
        driftOf: item => item.drift,
        currentU: () => 0.5
    });
    ['clockPosition', 'setClockTransition', 'clockHome', 'clockTarget', 'clockTravelMs',
        'syncClockDrift'].forEach(name => {
        vm.runInContext(functionSource(name), ctx);
    });
    ctx.syncClockDrift({ fromU: 0.5, toU: 1, animMs: 22500 });
    assert.deepEqual(writes.filter(([key]) => key === 'transform'), [
        ['transform', 'translate3d(0px,0,0)'],
        ['transform', 'translate3d(48px,0,0)']
    ]);
    assert.equal(ctx.clockLeg.from, 0);
    assert.equal(ctx.clockLeg.dur, 24000);
    assert.equal(clock.style.transition, 'transform 24000ms linear, opacity 900ms linear');
});

test('clock fades five seconds after chrome and returns when chrome is shown', () => {
    const classes = new Set();
    let timerCallback = null;
    let timerDelay = 0;
    const root = { classList: {
        add: name => classes.add(name),
        remove: (...names) => names.forEach(name => classes.delete(name))
    } };
    const ctx = vm.createContext({
        CLOCK_FADE_DELAY_MS: 5000,
        open: true, dark: false, chromeHidden: false, lastChromeAt: 0,
        clockFadeTimer: 0,
        clearPeeks: () => {},
        clockFades: () => true,
        $: () => root,
        setTimeout: (fn, delay) => { timerCallback = fn; timerDelay = delay; return 42; },
        clearTimeout: () => {},
        clockHome: () => assert.fail('text visibility must not reset clock'),
        syncClockDrift: () => assert.fail('text visibility must not restart clock')
    });
    vm.runInContext(functionSource('hideChrome') + '\n' + functionSource('showChrome'), ctx);
    ctx.hideChrome();
    assert.equal(ctx.chromeHidden, true);
    assert.equal(classes.has('chrome-off'), true);
    assert.equal(timerDelay, 5000);
    timerCallback();
    assert.equal(classes.has('clock-off'), true);
    ctx.showChrome();
    assert.equal(ctx.chromeHidden, false);
    assert.equal(classes.has('chrome-off'), false);
    assert.equal(classes.has('clock-off'), false);
});

test('the real clock drift range and speed match what the tests assume', () => {
    assert.match(source, /var CLOCK_DRIFT_MAX = 48;/);
    assert.match(source, /var CLOCK_DRIFT_PX_PER_SECOND = 2;/);
});

test('with the clock set to Keep showing, hiding the text never schedules a clock fade', () => {
    const classes = new Set();
    let scheduled = 0;
    const root = { classList: {
        add: name => classes.add(name),
        remove: (...names) => names.forEach(name => classes.delete(name))
    } };
    const ctx = vm.createContext({
        CLOCK_FADE_DELAY_MS: 5000,
        open: true, dark: false, chromeHidden: false, lastChromeAt: 0, clockFadeTimer: 0,
        clearPeeks: () => {},
        clockFades: () => false,
        $: () => root,
        setTimeout: () => { scheduled++; return 1; },
        clearTimeout: () => {}
    });
    vm.runInContext(functionSource('hideChrome'), ctx);
    ctx.hideChrome();
    assert.equal(classes.has('chrome-off'), true, 'text still hides');
    assert.equal(scheduled, 0);
    assert.equal(classes.has('clock-off'), false);
});

test('the clock preference defaults to Fade, only Keep disables it, and Settings offers both', () => {
    const src = source;
    assert.match(src, /function clockFades\(\) \{ return prefs\(\)\.clock !== 'keep'; \}/);
    const prefs = fs.readFileSync(new URL('../src/js/prefs.js', import.meta.url), 'utf8');
    assert.match(prefs, /clock: 'fade'/);
    const settings = fs.readFileSync(new URL('../src/js/settings-screensaver.js', import.meta.url), 'utf8');
    assert.match(settings, /key: 'clock', options: \[\['fade', 'Fade'\], \['keep', 'Keep showing'\]\]/);
});

test('screensaver now-playing uses a finite marquee independent of Home focus', () => {
    const calls = [];
    const musicBox = { classList: { toggle: () => {} } };
    const title = {};
    const artist = {};
    const nodes = {
        'ss-music': musicBox,
        'ss-music-title': title,
        'ss-music-artist': artist
    };
    const music = {
        fillMarquee: (...args) => calls.push(args),
        usable: () => true,
        current: () => ({ title: 'A very long track title', artist: 'An artist' }),
        providerLabel: () => 'Navidrome',
        isRadio: () => false
    };
    const ctx = vm.createContext({
        window: { Music: music }, Music: music,
        $: id => nodes[id], musicReady: () => true,
        dark: false, lastMusicSig: '', lastMusicLine: '',
        metaLine: (provider, detail) => provider + ' - ' + detail,
        peekMusic: () => {}, renderLegend: () => {}
    });
    vm.runInContext(functionSource('fillLine') + '\n' + functionSource('renderMusic'), ctx);
    ctx.renderMusic();
    const titleCall = calls.filter(args => args[0] === title)[0];
    assert.ok(titleCall);
    assert.equal(titleCall[2], true);
    assert.equal(titleCall[3].loop, false);
    assert.equal(titleCall[3].honorHold, false);
});

test('screensaver caption marquees also stop after three passes', () => {
    const calls = [];
    const caption = { classList: { toggle: () => {} } };
    const ctx = vm.createContext({
        captionText: '', captionSub: '',
        cleanCaption: text => text,
        captionProvider: () => 'Bing',
        metaLine: (provider, detail) => provider + ' - ' + detail,
        fillLine: (...args) => calls.push(args),
        $: id => id === 'ss-caption' ? caption : {},
        pictureMenuLabel: () => 'Mix'
    });
    vm.runInContext(functionSource('caption'), ctx);
    ctx.caption({ title: 'A long photo caption', sub: 'Details' });
    assert.equal(calls.length, 2);
    assert.equal(calls[0][3], false);
    assert.equal(calls[1][3], false);
});

test('dark screensaver ticks do not update clock text or reset motion', () => {
    const ctx = vm.createContext({
        dark: true,
        updateClock: () => assert.fail('clock update behind black veil'),
        clockHome: () => assert.fail('clock reset behind black veil')
    });
    vm.runInContext(functionSource('tick'), ctx);
    ctx.tick();
});

test('waking from black explicitly restarts music marquee and updates clock', () => {
    const events = [];
    const ctx = vm.createContext({
        dark: true, screenIsOff: false, openedAt: 0, layers: [], front: 0, DevLog: { log() {} },
        $: () => null,
        showChrome: () => events.push('visible'),
        renderMusic: force => events.push(force === true ? 'restart music' : 'music'),
        updateClock: () => events.push('clock'),
        window: {}
    });
    vm.runInContext(functionSource('wakeFromDark'), ctx);
    assert.equal(ctx.wakeFromDark(), true);
    assert.equal(ctx.dark, false);
    assert.deepEqual(events, ['visible', 'restart music', 'clock']);
});
