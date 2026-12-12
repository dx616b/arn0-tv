import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const source = read('src/js/screen-off.js');

function setup({ screenOff = true, vetroPort, startService = true, response } = {}) {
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
        Prefs: { get: () => ({ screensaver: { screenOff }, appearance: { vetroPort } }) },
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
    const on = setup({ response: ok });
    on.ScreenOff.onDark();
    await flush();
    await flush();
    assert.equal(on.requests.length, 1);
    assert.equal(on.requests[0].method, 'POST');
    assert.equal(on.requests[0].url, 'http://127.0.0.1:18123/screen-off');
    assert.deepEqual([...on.logs], ['Screen off via Vetro: ok; press any remote button to turn the screen on']);
    on.wakeKey();
    await flush(); await flush();
    assert.equal(on.requests[1].method, 'POST');
    assert.equal(on.requests[1].url, 'http://127.0.0.1:18123/screen-wake');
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
    assert.equal(f.requests[0].url, 'http://127.0.0.1:18123/screen-off?port=9010');
    f.wakeKey();
    await flush(); await flush();
    assert.equal(f.requests[1].url, 'http://127.0.0.1:18123/screen-wake?port=9010');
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

test('screen-off stays opt-in and its controls live together in Screen saver', () => {
    const html = read('src/index.html');
    const scripts = [...html.matchAll(/<script src="(js\/[^"]+)"/g)].map(m => m[1]);
    assert.ok(scripts.indexOf('js/screen-off.js') > scripts.indexOf('js/devlog.js'));
    assert.ok(scripts.indexOf('js/screen-off.js') < scripts.indexOf('js/screensaver.js'));
    assert.match(read('src/js/prefs.js'), /screenOff: false/);
    assert.match(read('src/js/settings-screensaver.js'), /title: 'Screen off'.*key: 'screenOff'/);
    assert.match(read('src/js/settings-screensaver.js'), /SettingsVetro\.appendInlineControls\(chips\)/);
    assert.match(read('src/js/screensaver.js'), /DevLog\.log\('Screen saver dark after ' \+ darkAfter\(\)\.label\);[\s\S]*?if \(window\.ScreenOff\) \{\s*ScreenOff\.onDark\(function \(reason\) \{/);
    assert.doesNotMatch(read('src/js/home.js'), /ScreenOff\.actions\(\)/);
    assert.match(read('src/js/home.js'), /if \(window\.SystemInfo\) actions = actions\.concat\(SystemInfo\.actions\(\)\);/);
    assert.match(read('src/js/home.js'), /if \(window\.PlatformProbe\) actions = actions\.concat\(PlatformProbe\.actions\(\)\);/);
    assert.doesNotMatch(html, /id="vetro-settings"|id="vetro-body"/);
    assert.doesNotMatch(read('src/js/settings.js'), /registerChipPage\('vetro-settings'/);
    assert.doesNotMatch(read('src/service/main.js'), /vetro-status/);
});

function saverControls({ port = 0 } = {}) {
    const body = { innerHTML: '', children: [], appendChild(c) { this.children.push(c); } };
    const status = { textContent: '' };
    const toasts = [];
    const calls = [];
    const menus = [];
    const prefs = { appearance: { vetroPort: port } };
    let saved = 0;
    const ctx = vm.createContext({
        UI: {
            $: id => id === 'screensaver-body' ? body : id === 'screensaver-vetro-status' ? status : null,
            toast: t => toasts.push(t), busyShow() {}, busyHide() {},
            menu: (title, items, opts) => menus.push({ title, items, opts })
        },
        SettingsCore: {
            chip: (label, selected, item) => ({ label, selected, item }),
            note: text => ({ note: text, id: '' }),
            withFocusRestore: (b, fn) => fn(),
            rename: (initial, cb) => { ctx.__rename = cb; }
        },
        Prefs: { get: () => prefs, save: () => { saved++; return true; } },
        SettingsScreensaver: { render: () => { ctx.__screensaverRendered = (ctx.__screensaverRendered || 0) + 1; } },
        ScreenOff: {
            describe: r => 'described ' + r,
            request: cb => { calls.push('request'); cb(ctx.__off); }
        }
    });
    ctx.window = ctx;
    vm.runInNewContext(read('src/js/settings-vetro.js'), ctx);
    return { ctx, body, status, toasts, calls, menus, prefs, saved: () => saved };
}

test('Screen saver bundles the toggle, Vetro port and one confirmed end-to-end Test', () => {
    const f = saverControls();
    const chips = { children: [], appendChild(c) { this.children.push(c); } };
    f.ctx.SettingsVetro.appendInlineControls(chips);
    assert.deepEqual(chips.children.map(c => c.item.kind), ['port', 'screenoff']);
    assert.equal(f.ctx.SettingsVetro.inlineStatusNote().id, 'screensaver-vetro-status');

    f.ctx.SettingsVetro.activateInline({ kind: 'port' });
    f.menus[0].items[0].run();
    assert.equal(f.ctx.__screensaverRendered, 1, 'saving the inline port redraws Screen saver');

    f.ctx.__off = null;
    f.ctx.SettingsVetro.activateInline({ kind: 'screenoff' });
    assert.equal(f.menus[f.menus.length - 1].title, 'Test screen off?');
    assert.deepEqual(f.calls, [], 'the TV stays on until the test is confirmed');
    f.menus[f.menus.length - 1].items[0].run();
    assert.deepEqual(f.calls, ['request']);
    assert.equal(f.status.textContent, 'Screen is off. Press any button on the remote to turn it on.');

    f.ctx.__off = 'no-shard';
    f.ctx.SettingsVetro.activateInline({ kind: 'screenoff' });
    f.menus[f.menus.length - 1].items[0].run();
    assert.equal(f.status.textContent, 'Screen off: described no-shard');
});

test('the Vetro port is saved, Auto clears it, and invalid ports are refused', () => {
    const f = saverControls({ port: 9010 });
    const chips = { children: [], appendChild(c) { this.children.push(c); } };
    f.ctx.SettingsVetro.appendInlineControls(chips);
    assert.equal(chips.children[0].label, 'Port 9010');
    f.ctx.SettingsVetro.activateInline({ kind: 'port' });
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

test('Resource details stays companion-based, and no standalone Vetro settings page remains', () => {
    const ctx = vm.createContext({ window: {}, Prefs: { get: () => ({ sound: { enabled: false } }) } });
    vm.runInNewContext(read('src/js/settings-advanced.js'), ctx);
    const labels = Array.from(ctx.window.SettingsAdvanced.systemEntries(), entry => entry.label);
    assert.deepEqual(labels, ['Resource details', 'Navigation sound']);
    assert.doesNotMatch(labels.join(' '), /Vetro/);
    assert.doesNotMatch(read('src/index.html'), /system-info-port|vetro-settings|vetro-body/);
    assert.doesNotMatch(read('src/js/settings.js'), /registerChipPage\('vetro-settings'/);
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
