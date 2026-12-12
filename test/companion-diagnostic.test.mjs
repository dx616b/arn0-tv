import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/companion-diagnostic.js', import.meta.url), 'utf8');
function setup(options = {}) {
    const logs = [];
    const requests = [];
    const launches = [];
    let launched = false;
    const app = {
        getCurrentApplication: () => ({ appInfo: { id: 'a4G8aqIL3a.Launcher', packageId: 'a4G8aqIL3a', version: '0.9.16' } }),
        getAppsInfo: ok => ok([
            { id: 'a4G8aqIL3a.svc', packageId: 'a4G8aqIL3a', name: 'Arn0+ Companion', version: '0.9.16' },
            { id: 'unrelated.app', packageId: 'unrelated', name: 'Private unrelated app' }
        ]),
        getAppsContext: ok => ok(launched ? [{ appId: 'a4G8aqIL3a.svc', id: '42' }] : []),
        launch: (id, ok, fail) => {
            launches.push(id);
            if (options.launchError) fail({ name: 'NotFoundError', message: 'No matching service' });
            else { launched = true; ok(); }
        }
    };
    function XHR() {}
    XHR.prototype.open = function (method, url) { this.url = url; requests.push(url); };
    XHR.prototype.abort = function () {};
    XHR.prototype.send = function () {
        if (options.hang) return;
        if (this.url.includes(':8123')) { this.onerror(); return; }
        this.status = 200;
        this.responseText = options.badJson ? 'invalid' : JSON.stringify({
            service: 'Arn0+ Companion', build: 'issue96-port18123-1', port: 18123, uptimeSeconds: 4,
            secret: 'must not log raw response'
        });
        this.onload();
    };
    const ctx = { DevLog: { log: text => logs.push(text) }, XMLHttpRequest: XHR,
        setTimeout: (fn, ms) => setTimeout(fn, ms === 1000 ? 0 : 20), clearTimeout,
        tizen: options.noTizen ? undefined : { application: app } };
    ctx.window = ctx;
    vm.runInNewContext(source, ctx);
    return { run: ctx.CompanionDiagnostic.run, logs, requests, launches };
}

test('startup diagnostic uses the installed package ID and probes both ports before and after launch', async () => {
    const f = setup();
    await f.run();
    assert.deepEqual(f.launches, ['a4G8aqIL3a.svc']);
    assert.equal(f.requests.length, 8);
    for (const port of [8123, 18123]) {
        for (const route of ['/health', '/cpu']) {
            assert.equal(f.requests.filter(url => url === `http://127.0.0.1:${port}${route}`).length, 2);
        }
    }
    const log = f.logs.join('\n');
    assert.match(log, /expected service=a4G8aqIL3a.svc/);
    assert.match(log, /launch a4G8aqIL3a.svc -> success/);
    assert.match(log, /running before launch -> \[\]/);
    assert.match(log, /running after launch.*a4G8aqIL3a.svc/);
    assert.match(log, /issue96-port18123-1/);
    assert.match(log, /network failure/);
    assert.doesNotMatch(log, /Private unrelated app|must not log raw response/);
});

test('startup diagnostic reports exact launch errors and tolerates invalid health JSON', async () => {
    const f = setup({ launchError: true, badJson: true });
    await f.run();
    assert.match(f.logs.join('\n'), /NotFoundError: No matching service/);
    assert.match(f.logs.join('\n'), /invalid health JSON/);
    assert.match(f.logs.at(-1), /diagnostic end/);
});

test('missing Tizen and stuck HTTP requests remain bounded; overlapping runs are ignored', async () => {
    const f = setup({ noTizen: true, hang: true });
    const first = f.run();
    await f.run();
    await first;
    assert.equal(f.requests.length, 8);
    assert.equal(f.launches.length, 0);
    assert.match(f.logs.join('\n'), /identity unavailable/);
    assert.match(f.logs.join('\n'), /deadline exceeded/);
    assert.match(f.logs.at(-1), /diagnostic end/);
    await f.run();
    assert.equal(f.requests.length, 16, 'a completed diagnostic can be run again');
});
