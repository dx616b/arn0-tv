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
    assert.deepEqual([...on.logs], ['Screen off via Vetro: ok, the rule ran']);
});

test('the configured Vetro port is passed on', async () => {
    const f = setup({ vetroPort: 9010, response: ok });
    f.ScreenOff.request();
    await flush();
    await flush();
    assert.equal(f.requests[0].url, 'http://127.0.0.1:8123/screen-off?port=9010');
});

test('every failure is logged in words, and tells the user how to create the missing rule', async () => {
    const reasons = {
        'no-rule': /Remapper.*HTTP "arn0-screen-off".*Turn off screen/,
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

test('the Lab row tests it without waiting for the saver', async () => {
    const f = setup({ screenOff: false, response: ok });
    const [row] = f.ScreenOff.actions();
    assert.match(row.label, /Screen off via Vetro: test now/);
    row.run();
    await flush(); await flush();
    assert.equal(f.requests.length, 1, 'works even when the setting is off, because the user asked for the test');
});

test('it is wired in: script order, preference, setting row, saver hook and Lab row', () => {
    const scripts = [...read('src/index.html').matchAll(/<script src="(js\/[^"]+)"/g)].map(m => m[1]);
    assert.ok(scripts.indexOf('js/screen-off.js') > scripts.indexOf('js/devlog.js'));
    assert.ok(scripts.indexOf('js/screen-off.js') < scripts.indexOf('js/screensaver.js'));
    assert.match(read('src/js/prefs.js'), /screenOff: false/);
    assert.match(read('src/js/settings-screensaver.js'),
        /title: 'Turn the screen off when it goes black \(needs Vetro\)', key: 'screenOff', options: \[\[false, 'Off'\], \[true, 'On'\]\]/);
    assert.match(read('src/js/settings-screensaver.js'), /screenOff: 'Needs Vetro\./);
    assert.match(read('src/js/screensaver.js'), /DevLog\.log\('Screen saver dark after ' \+ darkAfter\(\)\.label\);\s*if \(window\.ScreenOff\) ScreenOff\.onDark\(\);/);
    assert.match(read('src/js/home.js'), /if \(window\.ScreenOff\) actions = actions\.concat\(ScreenOff\.actions\(\)\);/);
});
