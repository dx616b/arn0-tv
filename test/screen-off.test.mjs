import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const source = read('src/js/screen-off.js');

function setup({ screenOff = true, vetroEnabled = true, vetroPort, startService = true, response } = {}) {
    const logs = [];
    const requests = [];
    const documentHandlers = {};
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
        Prefs: { get: () => ({ screensaver: { screenOff }, vetro: { enabled: vetroEnabled, port: vetroPort } }) },
        XMLHttpRequest: XHR,
        Promise,
        document: { addEventListener: (type, handler) => { documentHandlers[type] = handler; } },
        SystemInfo: startService ? { startService: () => Promise.resolve(null) } : undefined
    });
    ctx.window = ctx;
    vm.runInNewContext(source, ctx);
    return { ScreenOff: ctx.ScreenOff, logs, requests, wakeKey: () => documentHandlers.keydown && documentHandlers.keydown() };
}

const ok = { status: 200, body: '{"ok":true}' };
const flush = () => new Promise(resolve => setImmediate(resolve));

test('it only does anything when the setting is on', async () => {
    const off = setup({ screenOff: false, response: ok });
    off.ScreenOff.onDark();
    await flush();
    assert.equal(off.requests.length, 0);
    const globallyOff = setup({ vetroEnabled: false, response: ok });
    globallyOff.ScreenOff.onDark();
    await flush();
    assert.equal(globallyOff.requests.length, 0, 'the Vetro master switch disables feature requests');
    const on = setup({ response: ok });
    on.ScreenOff.onDark();
    await flush();
    await flush();
    assert.equal(on.requests.length, 1);
    assert.equal(on.requests[0].method, 'POST');
    assert.equal(on.requests[0].url, 'http://127.0.0.1:8123/screen-off');
    assert.deepEqual([...on.logs], ['Screen off via Vetro: ok; press any remote button to turn the screen on']);
    on.wakeKey();
    await flush(); await flush();
    assert.equal(on.requests[1].method, 'POST');
    assert.equal(on.requests[1].url, 'http://127.0.0.1:8123/screen-wake');
    on.wakeKey();
    await flush();
    assert.equal(on.requests.length, 2, 'only the first delivered key notifies Vetro');
    assert.match(on.logs[1], /Screen wake via Vetro: Vetro marked the screen awake/);
});

test('a failed screen-off request does not send a wake notification', async () => {
    const f = setup({ response: { status: 200, body: '{"ok":false,"reason":"no-shard"}' } });
    f.ScreenOff.request();
    await flush(); await flush();
    f.wakeKey();
    await flush();
    assert.equal(f.requests.length, 1);
});

test('the configured Vetro port is passed on', async () => {
    const f = setup({ vetroPort: 9010, response: ok });
    f.ScreenOff.request();
    await flush();
    await flush();
    assert.equal(f.requests[0].url, 'http://127.0.0.1:8123/screen-off?port=9010');
    f.wakeKey();
    await flush(); await flush();
    assert.equal(f.requests[1].url, 'http://127.0.0.1:8123/screen-wake?port=9010');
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

test('screen-off is not exported as a Lab action', () => {
    const f = setup({ screenOff: false, response: ok });
    assert.equal(f.ScreenOff.actions, undefined);
    assert.doesNotMatch(read('src/js/home.js'), /ScreenOff\.actions\(\)/);
});

test('Vetro settings are centralized and Screen off remains feature-specific', () => {
    const html = read('src/index.html');
    const scripts = [...html.matchAll(/<script src="(js\/[^"]+)"/g)].map(m => m[1]);
    assert.ok(scripts.indexOf('js/screen-off.js') > scripts.indexOf('js/devlog.js'));
    assert.ok(scripts.indexOf('js/screen-off.js') < scripts.indexOf('js/screensaver.js'));
    assert.match(read('src/js/prefs.js'), /screenOff: false/);
    assert.match(read('src/js/prefs.js'), /enabled: false,\s*\/\/ global permission for optional Vetro-backed features/);
    assert.match(read('src/js/settings-screensaver.js'), /title: 'Screen off'.*key: 'screenOff'/);
    assert.match(read('src/js/settings-screensaver.js'), /option\.classList\.add\('disabled'\)/);
    assert.match(read('src/js/settings-screensaver.js'), /SettingsVetro\.screenOffAvailable\(\)/);
    assert.match(read('src/js/screensaver.js'), /DevLog\.log\('Screen saver dark after ' \+ darkAfter\(\)\.label\);[\s\S]*?if \(window\.ScreenOff\) \{\s*ScreenOff\.onDark\(function \(reason\) \{/);
    assert.doesNotMatch(read('src/js/home.js'), /ScreenOff\.actions\(\)/);
    assert.match(read('src/js/home.js'), /if \(window\.SystemInfo\) actions = actions\.concat\(SystemInfo\.actions\(\)\);/);
    assert.match(read('src/js/home.js'), /if \(window\.PlatformProbe\) actions = actions\.concat\(PlatformProbe\.actions\(\)\);/);
    assert.match(html, /id="vetro-settings"[\s\S]*id="vetro-body"/);
    assert.match(read('src/js/settings.js'), /registerChipPage\('vetro-settings'/);
    assert.match(read('src/service/main.js'), /vetro-status/);
});

function makeNode(tag, className, text) {
    const classes = new Set(String(className || '').split(/\s+/).filter(Boolean));
    return {
        tagName: tag, className: className || '', textContent: text || '', children: [],
        classList: { add(name) { classes.add(name); } },
        appendChild(child) { this.children.push(child); }
    };
}

function vetroSettings({ enabled = true, port = 0, statusResult } = {}) {
    const body = makeNode('div');
    Object.defineProperty(body, 'innerHTML', { set() { this.children = []; } });
    const statusLine = { textContent: '' };
    const toasts = [];
    const calls = [];
    const menus = [];
    const prefs = { vetro: { enabled, port, processRanking: false }, screensaver: { screenOff: false } };
    let saved = 0;
    const ctx = vm.createContext({
        UI: {
            $: id => id === 'vetro-body' ? body : id === 'vetro-status' ? statusLine : null,
            el: makeNode,
            toast: text => toasts.push(text), busyShow() {}, busyHide() {},
            menu: (title, items, opts) => menus.push({ title, items, opts })
        },
        SettingsCore: {
            chip: (label, selected, item) => Object.assign(makeNode('div', 'chip', label), { selected, item }),
            note: text => makeNode('p', 'setting-note', text),
            withFocusRestore: (container, render) => render(),
            rename: (initial, callback) => { ctx.__rename = callback; }
        },
        Prefs: { get: () => prefs, save: () => { saved++; return true; } },
        SystemInfo: { vetroStatus: () => Promise.resolve(statusResult || { ok: true, value: { ok: true, state: 'unknown' } }) },
        ScreenOff: {
            describe: reason => 'described ' + reason,
            request: callback => { calls.push('request'); callback(ctx.__off); }
        },
        Promise
    });
    ctx.window = ctx;
    vm.runInNewContext(read('src/js/settings-vetro.js'), ctx);
    return { ctx, body, statusLine, toasts, calls, menus, prefs, saved: () => saved };
}

test('Vetro settings centralize the master switch, port and confirmed end-to-end test', async () => {
    const f = vetroSettings({ port: 9010 });
    f.ctx.SettingsVetro.show();
    await flush();
    assert.equal(f.ctx.SettingsVetro.connected(), true);
    assert.deepEqual(f.body.children.map(block => block.children[0].textContent), [
        'Vetro integration', 'Vetro port', 'End-to-end test'
    ]);
    assert.deepEqual(f.body.children[0].children[1].children.map(c => c.item.kind), ['enabled', 'enabled']);
    assert.equal(f.body.children[1].children[1].children[0].textContent, 'Port 9010');
    assert.deepEqual(f.body.children[2].children[1].children.map(c => c.item.kind), ['test', 'check']);

    f.ctx.SettingsVetro.activate({ kind: 'enabled', value: false });
    assert.equal(f.prefs.vetro.enabled, false);
    assert.equal(f.ctx.SettingsVetro.summary(), 'Off');
    f.ctx.SettingsVetro.activate({ kind: 'enabled', value: true });
    await flush();
    assert.equal(f.prefs.vetro.enabled, true);

    f.ctx.SettingsVetro.activate({ kind: 'port' });
    f.menus[0].items[0].run();
    assert.equal(f.prefs.vetro.port, 0, 'Auto clears the custom port');
    f.menus[0].items[1].run();
    f.ctx.__rename('80');
    assert.equal(f.prefs.vetro.port, 0, 'ports below 1024 are refused');
    f.ctx.__rename('9100');
    assert.equal(f.prefs.vetro.port, 9100);

    f.ctx.__off = null;
    f.ctx.SettingsVetro.activate({ kind: 'test' });
    assert.equal(f.menus[f.menus.length - 1].title, 'Test screen off?');
    assert.deepEqual(f.calls, [], 'the panel stays on until the test is confirmed');
    f.menus[f.menus.length - 1].items[0].run();
    assert.deepEqual(f.calls, ['request']);
    assert.match(f.statusLine.textContent, /Test passed/);
    assert.ok(f.saved() >= 4);
});

test('Vetro availability check gates Screen off On', async () => {
    const f = vetroSettings({ enabled: true, statusResult: { ok: false, reason: 'no-shard' } });
    f.ctx.SettingsVetro.show();
    await flush();
    assert.equal(f.ctx.SettingsVetro.connected(), false);
    assert.equal(f.ctx.SettingsVetro.screenOffAvailable(), false);
    assert.match(f.statusLine.textContent, /Arn0\+ Shard is not installed/);
});

test('System settings centralize Vetro while Resource details keeps core readings local', () => {
    const ctx = vm.createContext({ window: {}, Prefs: { get: () => ({ vetro: { enabled: false }, sound: { enabled: false } }) } });
    vm.runInNewContext(read('src/js/settings-advanced.js'), ctx);
    const entries = Array.from(ctx.window.SettingsAdvanced.systemEntries());
    assert.deepEqual(entries.map(entry => entry.label), ['Resource details', 'Vetro integration', 'Navigation sound']);
    assert.equal(entries[1].value, 'Off');
    assert.match(read('src/index.html'), /id="vetro-settings"[\s\S]*id="vetro-body"/);
    assert.match(read('src/js/settings.js'), /registerChipPage\('vetro-settings'/);
    assert.doesNotMatch(read('src/js/settings-system.js'), /saveVetroPort|editVetroPort|resource-port|portRow|renderPort/);
    assert.match(read('src/js/settings-system.js'), /processSourceRow/);
    assert.match(read('src/js/settings-system.js'), /return \[\[appsRow, processSourceRow, refreshRow\]\]/);
    assert.match(read('src/js/settings-system.js'), /processVisibility\(requestedSource\)/);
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
