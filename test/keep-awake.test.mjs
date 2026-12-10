import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const source = read('src/js/keep-awake.js');

function setup({ enabled = true, appcommon = true, playRejects = false, hidden = false } = {}) {
    const logs = [];
    const calls = [];
    const listeners = {};
    const video = {
        attrs: {}, listeners: {}, paused: true, loads: 0,
        setAttribute(k, v) { this.attrs[k] = v; },
        removeAttribute(k) { delete this.attrs[k]; delete this.src; },
        addEventListener(n, fn) { this.listeners[n] = fn; },
        play() { this.paused = false; return playRejects ? Promise.reject(new Error('blocked')) : Promise.resolve(); },
        pause() { this.paused = true; },
        load() { this.loads++; }
    };
    const stage = { children: [], insertBefore(el) { this.children.unshift(el); } };
    const doc = {
        hidden,
        createElement: () => video,
        getElementById: id => (id === 'stage' ? stage : null),
        body: stage,
        addEventListener: (n, fn) => { listeners['doc:' + n] = fn; }
    };
    const prefs = { screensaver: { keepAwake: enabled } };
    const ctx = vm.createContext({
        DevLog: { log: m => logs.push(m) },
        Prefs: { get: () => prefs },
        document: doc,
        Screensaver: { isOpen: () => ctx.__open },
        webapis: appcommon ? { appcommon: {
            AppCommonScreenSaverState: { SCREEN_SAVER_OFF: 0, SCREEN_SAVER_ON: 1 },
            setScreenSaver(state, ok) { calls.push(state); ok('ok'); }
        } } : undefined
    });
    ctx.__open = false;
    ctx.window = ctx;
    ctx.addEventListener = (n, fn) => { listeners[n] = fn; };
    vm.runInContext(source, ctx);
    return { KeepAwake: ctx.KeepAwake, ctx, logs, calls, video, stage, doc, listeners, prefs };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('on: asks the TV to hold its saver off and plays a muted, looping clip behind everything', async () => {
    const f = setup();
    f.KeepAwake.start();
    await flush();
    assert.deepEqual([...f.calls], [0]);
    assert.equal(f.KeepAwake.isActive(), true);
    assert.equal(f.video.src, 'media/keep-awake.mp4');
    assert.equal(f.video.muted, true);
    assert.equal(f.video.loop, true);
    assert.equal(f.video.paused, false);
    assert.equal(f.video.id, 'keep-awake');
    assert.equal(f.stage.children[0], f.video, 'inserted first, so behind the other layers');
    assert.ok(f.logs.some(l => /clip playing/.test(l)));
});

test('turning the option off unloads the clip and puts the TV saver back on, once', () => {
    const f = setup();
    f.KeepAwake.start();
    f.prefs.screensaver.keepAwake = false;
    f.KeepAwake.sync();
    assert.deepEqual([...f.calls], [0, 1]);
    assert.equal(f.video.paused, true);
    assert.equal(f.video.src, undefined, 'source removed');
    assert.equal(f.video.loads, 1, 'decoder released');
    assert.equal(f.KeepAwake.isActive(), false);
    f.KeepAwake.sync();
    assert.deepEqual([...f.calls], [0, 1], 'a second sync does nothing');
});

test('the saver no longer starts or stops the clip: stop() while the option is on changes nothing', () => {
    const f = setup();
    f.KeepAwake.start();
    f.KeepAwake.stop();
    assert.equal(f.KeepAwake.isActive(), true);
    assert.deepEqual([...f.calls], [0]);
    assert.equal(f.video.paused, false);
});

test('it starts when the app has loaded, on Home, with no saver involved', () => {
    const f = setup();
    assert.equal(f.KeepAwake.isActive(), false);
    f.listeners.load();
    assert.equal(f.KeepAwake.isActive(), true);
    assert.deepEqual([...f.calls], [0]);
    assert.equal(setup({ enabled: false }).KeepAwake.isActive(), false);
});

test('off by default: nothing is requested and no clip is created', () => {
    const f = setup({ enabled: false });
    f.KeepAwake.start();
    assert.equal(f.calls.length, 0);
    assert.equal(f.stage.children.length, 0);
    assert.equal(f.KeepAwake.isActive(), false);
});

test('start is idempotent and never runs while the app is hidden', () => {
    const f = setup();
    f.KeepAwake.start();
    f.KeepAwake.start();
    assert.deepEqual([...f.calls], [0]);
    const hidden = setup({ hidden: true });
    hidden.KeepAwake.start();
    assert.equal(hidden.calls.length, 0);
});

test('a TV without webapis.appcommon still plays the clip, and the log says why the API call was skipped', async () => {
    const f = setup({ appcommon: false });
    f.KeepAwake.start();
    await flush();
    assert.equal(f.video.paused, false);
    assert.ok(f.logs.some(l => /no webapis\.appcommon/.test(l) && /webapis\.js/.test(l)));
});

test('a clip the TV refuses to play is logged, and the saver is still restored on stop', async () => {
    const f = setup({ playRejects: true });
    f.KeepAwake.start();
    await flush();
    assert.ok(f.logs.some(l => /clip would not play/.test(l)));
    f.prefs.screensaver.keepAwake = false;
    f.KeepAwake.sync();
    assert.deepEqual([...f.calls], [0, 1]);
});

test('hiding the app releases everything and returning resumes it while the option is on', () => {
    const f = setup();
    f.KeepAwake.start();
    f.doc.hidden = true;
    f.listeners['doc:visibilitychange']();
    assert.equal(f.KeepAwake.isActive(), false);
    assert.deepEqual([...f.calls], [0, 1]);
    f.doc.hidden = false;
    f.listeners['doc:visibilitychange']();
    assert.equal(f.KeepAwake.isActive(), true, 'back in front: holds again, saver open or not');

    const g = setup();
    g.KeepAwake.start();
    g.doc.hidden = true;
    g.listeners['doc:visibilitychange']();
    g.prefs.screensaver.keepAwake = false;
    g.doc.hidden = false;
    g.listeners['doc:visibilitychange']();
    assert.equal(g.KeepAwake.isActive(), false, 'switched off meanwhile: stays off');
});

test('leaving the page releases the hold', () => {
    const f = setup();
    f.KeepAwake.start();
    f.listeners.pagehide();
    assert.deepEqual([...f.calls], [0, 1]);
});

test('Settings tells it when the option changes', () => {
    assert.match(read('src/js/settings-screensaver.js'), /if \(item\.key === 'keepAwake' && window\.KeepAwake\) KeepAwake\.sync\(\);/);
});

test('Samsung webapis.js is loaded first, the module before the saver, and the option is offered and off by default', () => {
    const html = read('src/index.html');
    const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1].replace(/\?.*/, ''));
    assert.equal(scripts[0], '$WEBAPIS/webapis/webapis.js');
    assert.ok(scripts.indexOf('js/keep-awake.js') > scripts.indexOf('js/devlog.js'));
    assert.ok(scripts.indexOf('js/keep-awake.js') < scripts.indexOf('js/screensaver.js'));
    assert.match(read('src/js/prefs.js'), /keepAwake: false/);
    assert.match(read('src/js/settings-screensaver.js'),
        /title: 'Keep TV screen saver away', key: 'keepAwake', options: \[\[false, 'Off'\], \[true, 'On'\]\]/);
});

test('the clip ships: a small H.264 MP4, no privilege was added for it', () => {
    const path = new URL('../src/media/keep-awake.mp4', import.meta.url);
    const size = statSync(path).size;
    assert.ok(size > 1000 && size < 64 * 1024, 'tiny: ' + size);
    const head = readFileSync(path).subarray(0, 12);
    assert.equal(head.subarray(4, 8).toString('latin1'), 'ftyp');
    assert.ok(readFileSync(path).includes(Buffer.from('avc1')), 'H.264');
    assert.doesNotMatch(read('src/config.xml'), /appcommon|screensaver/i, 'appcommon needs no privilege');
    const css = read('src/css/style.css');
    assert.match(css, /#keep-awake \{[^}]*z-index: -1/);
});

test('when the clip starts playing the radio stream is restarted at once, because the TV drops it', async () => {
    const f = setup();
    const restarts = [];
    f.ctx.Music = { restartStream: reason => restarts.push(reason) };
    f.KeepAwake.start();
    await flush();
    assert.deepEqual([...restarts], ['keep-awake clip started']);
    assert.ok(f.logs.indexOf('Keep awake: clip playing') >= 0);
});

test('without Music, or with Music that cannot restart, starting the clip still works', async () => {
    const f = setup();
    f.KeepAwake.start();
    await flush();
    assert.equal(f.KeepAwake.isActive(), true);
    const g = setup();
    g.ctx.Music = {};
    g.KeepAwake.start();
    await flush();
    assert.equal(g.KeepAwake.isActive(), true);
});
