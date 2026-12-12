import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const source = read('src/js/screen-off.js');

function setup({ screenOff = true, vetroPort, startService = true, response } = {}) {
    const logs = [];
    const requests = [];
    class XHR {
        open(method, url) { this.method = method; this.url = url; requests.push(this); }
        send() {
            Promise.resolve().then(() => {
                const r = typeof response === 'function' ? response(this) : response;
                if (r === 'error') this.onerror();
                else if (r === 'timeout') this.ontimeout();
                else { this.status = r.status; this.responseText = r.body; this.onload(); }
            });
        }
    }
    const ctx = vm.createContext({
        DevLog: { log: m => logs.push(m) },
        Prefs: { get: () => ({ screensaver: { screenOff }, appearance: { vetroPort } }) },
        XMLHttpRequest: XHR,
        Promise,
        SystemInfo: startService ? { startService: () => Promise.resolve(null) } : undefined
    });
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    return { ScreenOff: ctx.ScreenOff, logs, requests };
}

const ok = { status: 200, body: '{"ok":true}' };
const flush = () => new Promise(resolve => setImmediate(resolve));

test('it only does anything when the setting is on', async () => {
    const off = setup({ screenOff: false, response: ok });
    off.ScreenOff.onDark();
    await flush();
    assert.equal(off.requests.length, 0);
    const on = setup({ response: ok });
    on.ScreenOff.onDark();
    await flush();
    await flush();
    assert.equal(on.requests.length, 1);
    assert.equal(on.requests[0].method, 'POST');
    assert.equal(on.requests[0].url, 'http://127.0.0.1:8123/screen-off');
    assert.deepEqual([...on.logs], ['Screen off via Vetro: ok; press any remote button to turn the screen on']);
});

test('the configured Vetro port is passed on', async () => {
    const f = setup({ vetroPort: 9010, response: ok });
    f.ScreenOff.request();
    await flush();
    await flush();
    assert.equal(f.requests[0].url, 'http://127.0.0.1:8123/screen-off?port=9010');
});

test('every failure is logged in words, and tells the user what is missing', async () => {
    const reasons = {
        'no-shard': /"Arn0\+" Shard is not installed/,
        'shard-off': /installed but switched off/,
        'agent-unavailable': /root agent is not available/,
        'vetro-no-answer': /did not answer/,
        'vetro-unreachable': /could not reach Vetro/,
        'vetro-not-found': /not found/
    };
    for (const [reason, pattern] of Object.entries(reasons)) {
        const f = setup({ response: { status: 200, body: JSON.stringify({ ok: false, reason }) } });
        f.ScreenOff.request();
        await flush();
        await flush();
        assert.match(f.logs[0], pattern, reason);
    }
    let f = setup({ response: 'error' });
    f.ScreenOff.request();
    await flush(); await flush();
    assert.match(f.logs[0], /Arn0\+ background service is not running/);
    f = setup({ response: 'timeout' });
    f.ScreenOff.request();
    await flush(); await flush();
    assert.match(f.logs[0], /did not answer in time/);
    f = setup({ response: { status: 500, body: '' } });
    f.ScreenOff.request();
    await flush(); await flush();
    assert.match(f.logs[0], /local-http-500/);
});

test('one request at a time, and the next one is allowed once it has ended', async () => {
    const f = setup({ response: ok });
    f.ScreenOff.request();
    f.ScreenOff.request();
    await flush(); await flush();
    assert.equal(f.requests.length, 1);
    f.ScreenOff.request();
    await flush(); await flush();
    assert.equal(f.requests.length, 2);
});

test('screen-off test is not exported as a Lab action', () => {
    const f = setup({ screenOff: false, response: ok });
    assert.equal(f.ScreenOff.actions, undefined);
    assert.doesNotMatch(read('src/js/home.js'), /ScreenOff\.actions\(\)/);
});

test('screen-off stays opt-in and out of the public Lab; the setting is hidden pre-catalog', () => {
    const scripts = [...read('src/index.html').matchAll(/<script src="(js\/[^"]+)"/g)].map(m => m[1]);
    assert.ok(scripts.indexOf('js/screen-off.js') > scripts.indexOf('js/devlog.js'));
    assert.ok(scripts.indexOf('js/screen-off.js') < scripts.indexOf('js/screensaver.js'));
    assert.match(read('src/js/prefs.js'), /screenOff: false/);
    assert.doesNotMatch(read('src/js/settings-screensaver.js'), /Turn the screen off when it goes black|screenOff: 'Needs Vetro/);
    assert.match(read('src/js/screensaver.js'), /DevLog\.log\('Screen saver dark after ' \+ darkAfter\(\)\.label\);[\s\S]*?if \(window\.ScreenOff\) \{\s*ScreenOff\.onDark\(function \(reason\) \{/);
    assert.doesNotMatch(read('src/js/home.js'), /ScreenOff\.actions\(\)/);
    assert.match(read('src/js/home.js'), /if \(window\.SystemInfo\) actions = actions\.concat\(SystemInfo\.actions\(\)\);/);
    assert.match(read('src/js/home.js'), /if \(window\.PlatformProbe\) actions = actions\.concat\(PlatformProbe\.actions\(\)\);/);
});

test('check() asks the service where Vetro is and logs the answer', async () => {
    const found = setup({ response: { status: 200, body: '{"ok":true,"port":9010,"agentConnected":false,"shard":"missing"}' } });
    const results = [];
    found.ScreenOff.check(r => results.push(r));
    await flush(); await flush();
    assert.equal(found.requests[0].method, 'GET');
    assert.equal(found.requests[0].url, 'http://127.0.0.1:8123/vetro-status');
    assert.deepEqual(JSON.parse(JSON.stringify(results[0])), { ok: true, port: 9010, agentConnected: false, shard: 'missing' });
    assert.match(found.logs[0], /Vetro connection: found on port 9010, root agent not connected, screen-off Shard not installed/);

    const missing = setup({ vetroPort: 9010, response: { status: 200, body: '{"ok":false,"reason":"vetro-not-found"}' } });
    const r2 = [];
    missing.ScreenOff.check(r => r2.push(r));
    await flush(); await flush();
    assert.equal(missing.requests[0].url, 'http://127.0.0.1:8123/vetro-status?port=9010');
    assert.equal(r2[0].ok, false);
    assert.match(missing.logs[0], /Vetro connection: Vetro was not found/);

    const down = setup({ response: 'error' });
    down.ScreenOff.check(() => {});
    await flush(); await flush();
    assert.match(down.logs[0], /Arn0\+ background service is not running/);
});

function vetroPage({ port = 0 } = {}) {
    const body = { innerHTML: 'x', children: [], appendChild(c) { this.children.push(c); } };
    const status = { textContent: '' };
    const toasts = [];
    const calls = [];
    const menus = [];
    const prefs = { appearance: { vetroPort: port } };
    let saved = 0;
    const el = (tag, cls, text) => ({ tag, cls, text, children: [], appendChild(c) { this.children.push(c); }, id: '' });
    const ctx = vm.createContext({
        UI: {
            $: id => (id === 'vetro-body' ? body : id === 'vetro-status' ? status : null),
            el, toast: t => toasts.push(t), busyShow() {}, busyHide() {}, menu: (title, items, opts) => menus.push({ title, items, opts })
        },
        SettingsCore: {
            chip: (label, selected, item) => ({ label, selected, item }),
            note: text => ({ note: text, id: '' }),
            withFocusRestore: (b, fn) => fn(),
            rename: (initial, cb) => { ctx.__rename = cb; }
        },
        Prefs: { get: () => prefs, save: () => { saved++; return true; } },
        ScreenOff: {
            SHARD: 'Arn0+',
            describe: r => 'described ' + r,
            shardText: s => (s === 'ready' ? 'ready' : 'not installed'),
            check: cb => { calls.push('check'); cb(ctx.__check); },
            request: cb => { calls.push('request'); cb(ctx.__off); }
        }
    });
    ctx.window = ctx;
    vm.runInContext(read('src/js/settings-vetro.js'), ctx);
    return { ctx, body, status, toasts, calls, menus, prefs, saved: () => saved };
}

test('the Vetro page shows the port and both tests, and each test reports in words', () => {
    const f = vetroPage();
    f.ctx.SettingsVetro.render();
    const chips = f.body.children.filter(block => block.children).flatMap(block => block.children.flatMap(c => (c.children || [c])));
    assert.equal(f.body.children[0].note, 'Needs the Arn0+ Shard in Vetro.', 'the requirement is the first line of the page');
    const kinds = chips.filter(c => c.item).map(c => c.item.kind);
    assert.deepEqual(kinds, ['port', 'check', 'screenoff']);
    assert.equal(f.ctx.SettingsVetro.summary(), 'Auto');

    f.ctx.__check = { ok: true, port: 9005, agentConnected: true, shard: 'ready' };
    f.ctx.SettingsVetro.activate({ kind: 'check' });
    assert.equal(f.status.textContent, 'Vetro found on port 9005; root agent connected; screen-off Shard ready');
    f.ctx.__check = { ok: false, reason: 'vetro-not-found' };
    f.ctx.SettingsVetro.activate({ kind: 'check' });
    assert.equal(f.status.textContent, 'Vetro: described vetro-not-found');
    // Turning the screen off asks first; only the confirmed row sends anything
    f.ctx.__off = null;
    f.ctx.SettingsVetro.activate({ kind: 'screenoff' });
    assert.deepEqual([...f.calls], ['check', 'check'], 'nothing sent before the confirmation');
    let menu = f.menus[f.menus.length - 1];
    assert.equal(menu.title, 'Turn the screen off?');
    assert.match(menu.opts.detail, /To turn it on again, press any button on the remote/);
    assert.equal(menu.items[1].label, 'Cancel');
    menu.items[0].run();
    assert.equal(f.status.textContent, 'Screen is off. Press any button on the remote to turn it on.');
    f.ctx.__off = 'no-rule';
    f.ctx.SettingsVetro.activate({ kind: 'screenoff' });
    f.menus[f.menus.length - 1].items[0].run();
    assert.equal(f.status.textContent, 'Screen off: described no-rule');
    assert.deepEqual([...f.calls], ['check', 'check', 'request', 'request']);
});

test('the port is saved in the shared preference, Auto clears it, and a bad port is refused', () => {
    const f = vetroPage({ port: 9010 });
    assert.equal(f.ctx.SettingsVetro.summary(), 'Port 9010');
    f.ctx.SettingsVetro.activate({ kind: 'port' });
    const menu = f.menus[0];
    assert.equal(menu.title, 'Vetro port');
    menu.items[0].run();
    assert.equal(f.prefs.appearance.vetroPort, 0);
    assert.equal(f.saved(), 1);
    menu.items[1].run();
    f.ctx.__rename('80');
    assert.equal(f.prefs.appearance.vetroPort, 0, 'below 1024 is refused');
    f.ctx.__rename('abc');
    assert.equal(f.prefs.appearance.vetroPort, 0);
    f.ctx.__rename('9100');
    assert.equal(f.prefs.appearance.vetroPort, 9100);
});

test('Resource details uses the companion while Vetro controls remain hidden from System', () => {
    assert.match(read('src/index.html'), /<section id="vetro-settings"[\s\S]*?id="vetro-body"/);
    assert.match(read('src/index.html'), /<script src="js\/settings-vetro\.js"><\/script>/);
    assert.match(read('src/js/settings.js'), /registerChipPage\('vetro-settings', \{[\s\S]*?SettingsVetro\.render[\s\S]*?SettingsVetro\.activate/);
    const ctx = vm.createContext({ window: {}, Prefs: { get: () => ({ sound: { enabled: false } }) } });
    vm.runInContext(read('src/js/settings-advanced.js'), ctx);
    const labels = Array.from(ctx.window.SettingsAdvanced.systemEntries(), entry => entry.label);
    assert.deepEqual(labels, ['Resource details', 'Navigation sound']);
    assert.doesNotMatch(labels.join(' '), /Vetro/);
    assert.doesNotMatch(read('src/index.html'), /system-info-port/);
    assert.doesNotMatch(read('src/js/settings-system.js'), /saveVetroPort|editVetroPort|resource-port|portRow|renderPort/);
    assert.match(read('src/js/settings-system.js'), /rows: function \(\) \{ return \[\[refreshRow\]\]; \}/);
});


test('onDark passes the result on, so the saver knows when the TV screen is really off', async () => {
    const f = setup({ response: ok });
    const reasons = [];
    f.ScreenOff.onDark(r => reasons.push(r));
    await flush(); await flush();
    assert.deepEqual(reasons, [null]);
    const failed = setup({ response: { status: 200, body: '{"ok":false,"reason":"no-shard"}' } });
    const r2 = [];
    failed.ScreenOff.onDark(r => r2.push(r));
    await flush(); await flush();
    assert.deepEqual(r2, ['no-shard']);
    const off = setup({ screenOff: false, response: ok });
    const r3 = [];
    off.ScreenOff.onDark(r => r3.push(r));
    await flush(); await flush();
    assert.deepEqual(r3, [], 'setting off: nothing is asked and nobody is told');
});
