import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const makeShard = require('../shards/arn0/index.js');
const manifest = JSON.parse(readFileSync(new URL('../shards/arn0/manifest.json', import.meta.url), 'utf8'));
const OFF = 'busctl --timeout=3 call org.tizen.system.deviced /Org/Tizen/System/DeviceD/Display org.tizen.system.deviced.display ChangeState s lcdoff';
const GUARDED = /^\[ \$\(\( \$\(date \+%s\) - (\d{10}) \)\) -le 15 \] && (.*)$/;

function call(shard, method, sub, url) {
    return new Promise(resolve => {
        const res = { writeHead(code) { this.code = code; }, end(body) { resolve({ code: this.code, body: JSON.parse(body) }); } };
        const handled = shard.route({ method, url, resume() {} }, res, sub);
        if (handled === false) resolve({ handled: false });
    });
}

function shardWith(execute) {
    const ran = [];
    const shard = makeShard({ execute: (cmd, ms) => { ran.push([cmd, ms]); return execute(cmd); } });
    return { shard, ran };
}

test('the manifest asks only for exec and has an id Vetro accepts', () => {
    // Vetro's own limits (checkManifest in its plugin host): an install is refused otherwise
    assert.ok(manifest.name.length >= 1 && manifest.name.length <= 40);
    assert.ok(manifest.version.length >= 1 && manifest.version.length <= 24);
    assert.ok(manifest.description.length <= 160, 'description is ' + manifest.description.length);
    assert.ok(manifest.author.length <= 60);
    assert.equal(manifest.reserved, undefined);
    assert.ok(['install', 'resume', 'developer'].indexOf(manifest.id) < 0);
    assert.match(manifest.id, /^[a-z][a-z0-9-]{1,31}$/);
    assert.deepEqual(manifest.permissions, ['exec']);
    assert.equal(manifest.apiVersion, 1);
    assert.equal(manifest.main === undefined || manifest.main === 'index.js', true);
});

test('POST off runs the one fixed Picture Off command and reports ok when the TV answers i 0', async () => {
    const { shard, ran } = shardWith(() => Promise.resolve({ exit_code: 0, stdout: 'i 0\n' }));
    const result = await call(shard, 'POST', 'off');
    assert.deepEqual(result, { code: 200, body: { ok: true, state: 'off' } });
    assert.equal(ran.length, 1);
    const m = GUARDED.exec(ran[0][0]);
    assert.ok(m, ran[0][0]);
    assert.equal(m[2], OFF, 'the Picture Off command, unchanged');
    assert.ok(Math.abs(Number(m[1]) - Date.now() / 1000) < 5, 'stamped with the time of the request');
    assert.equal(ran[0][1], 8000);
    const status = (await call(shard, 'GET', 'status')).body;
    assert.equal(status.last.ok, true);
    assert.equal(status.last.action, 'off');
    assert.equal(status.state, 'off');
});

test('POST wake records an awake state without running a command', async () => {
    const { shard, ran } = shardWith(() => Promise.resolve({ exit_code: 0, stdout: 'i 0\\n' }));
    await call(shard, 'POST', 'off');
    const result = await call(shard, 'POST', 'wake');
    assert.deepEqual(result, { code: 200, body: { ok: true, state: 'awake' } });
    assert.equal(ran.length, 1, 'wake notification never runs a root command');
    const status = (await call(shard, 'GET', 'status')).body;
    assert.equal(status.state, 'awake');
    assert.equal(status.last.action, 'wake');
    assert.equal(status.last.ok, true);
});

test('a refusal, a timeout or a missing agent is reported, never as ok', async () => {
    let f = shardWith(() => Promise.resolve({ exit_code: 0, stdout: 'i -22\n' }));
    assert.deepEqual(await call(f.shard, 'POST', 'off'), { code: 502, body: { ok: false, reason: 'refused' } });
    f = shardWith(() => Promise.resolve({ exit_code: 1, stdout: '' }));
    assert.equal((await call(f.shard, 'POST', 'off')).body.ok, false);
    f = shardWith(() => Promise.resolve({ timed_out: true, stdout: '' }));
    assert.equal((await call(f.shard, 'POST', 'off')).body.ok, false);
    f = shardWith(() => Promise.reject(new Error('no agent')));
    assert.deepEqual(await call(f.shard, 'POST', 'off'), { code: 503, body: { ok: false, reason: 'agent-unavailable' } });
});

test('only off and wake POSTs plus the status GET are accepted; requests cannot alter commands', async () => {
    const { shard, ran } = shardWith(() => Promise.resolve({ exit_code: 0, stdout: 'i 0' }));
    assert.equal((await call(shard, 'GET', 'off')).handled, false, 'a GET never turns the screen off');
    assert.equal((await call(shard, 'POST', 'status')).handled, false);
    assert.equal((await call(shard, 'POST', 'exec')).handled, false);
    assert.equal((await call(shard, 'POST', 'off; reboot')).handled, false);
    assert.equal((await call(shard, 'GET', 'wake')).handled, false);
    assert.equal((await call(shard, 'POST', 'wake')).body.state, 'awake');
    assert.deepEqual(ran, [], 'wake reporting executes no command');
    const status = (await call(shard, 'GET', 'status')).body;
    assert.equal(status.ok, true);
    assert.equal(status.version, manifest.version);
    assert.equal(status.state, 'awake');
});

test('npm run pack:shard writes the one-file bundle Vetro installs', () => {
    execFileSync(process.execPath, ['scripts/pack-shard.mjs'], { cwd: new URL('..', import.meta.url).pathname });
    const bundle = JSON.parse(readFileSync(new URL(`../dist/${manifest.id}-${manifest.version}.vplugin`, import.meta.url), 'utf8'));
    assert.equal(bundle.format, 'vetro-plugin');
    assert.equal(bundle.version, 1);
    assert.deepEqual(bundle.manifest, manifest);
    assert.equal(bundle.files['index.js'], readFileSync(new URL('../shards/arn0/index.js', import.meta.url), 'utf8'));
    assert.ok(bundle.files['README.md']);
    assert.equal(bundle.files['manifest.json'], undefined, 'the manifest travels beside the files, not in them');
});

test('the command refuses to run when the agent starts it too late, so a delayed request cannot blank a screen someone has woken', () => {
    const { shard, ran } = shardWith(() => Promise.resolve({ exit_code: 0, stdout: 'i 0' }));
    return call(shard, 'POST', 'off').then(() => {
        const m = GUARDED.exec(ran[0][0]);
        const run = delay => {
            // the shell test the agent would evaluate, with "now" moved on by the delay
            const now = Number(m[1]) + delay;
            return now - Number(m[1]) <= 15;
        };
        assert.equal(run(2), true);
        assert.equal(run(15), true);
        assert.equal(run(16), false);
        assert.equal(run(60), false);
        // and the guard is real shell: with a stale stamp the && short-circuits
        const stale = ran[0][0].replace(m[1], String(Number(m[1]) - 600)).replace(OFF, 'echo ran');
        assert.equal(execFileSync('sh', ['-c', stale + '; true']).toString(), '');
        const fresh = ran[0][0].replace(OFF, 'echo ran');
        assert.equal(execFileSync('sh', ['-c', fresh]).toString().trim(), 'ran');
    });
});

test('GET apps lists running app ids from app_launcher -S, as Vetro itself reads them', async () => {
    const { shard, ran } = shardWith(() => Promise.resolve({ exit_code: 0, stdout: 'Running apps:\n\torg.example.App (1234)\n    3201907018807  (4321)\n\torg.example.App (9999)\n' }));
    const result = await call(shard, 'GET', 'apps');
    assert.equal(result.code, 200);
    assert.deepEqual(result.body.apps, ['org.example.App', '3201907018807']);
    assert.deepEqual(ran.map(r => r[0]), ['app_launcher -S']);
    assert.equal((await call(shard, 'POST', 'apps')).handled, false);
});

test('app start, stop and restart run fixed app_launcher scripts on a validated id', async () => {
    const { shard, ran } = shardWith(() => Promise.resolve({ exit_code: 0, stdout: 'CLOSED\n' }));
    const started = await call(shard, 'POST', 'app/start', '/api/app/start?id=Abc.Player');
    assert.equal(started.code, 200);
    assert.equal(started.body.ok, true);
    await call(shard, 'POST', 'app/stop', '/api/app/stop?id=Abc.Player');
    await call(shard, 'POST', 'app/restart', '/api/app/restart?id=Abc.Player');
    assert.equal(ran[0][0], 'app_launcher -s Abc.Player');
    assert.match(ran[1][0], /app_launcher -t Abc\.Player >\/dev\/null 2>&1;[\s\S]*app_launcher -k Abc\.Player/);
    assert.ok(!ran[1][0].includes('app_launcher -s'), 'stop never starts the app');
    assert.ok(ran[2][0].startsWith(ran[1][0] + '; sleep 1; app_launcher -s Abc.Player'));
    const status = (await call(shard, 'GET', 'status')).body;
    assert.equal(status.last.action, 'restart');
});

test('the stop script ends an app with -t, then -k only if its process is still there', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fake-launcher-'));
    const log = join(dir, 'log');
    const victim = spawn('sleep', ['30']);
    try {
        writeFileSync(join(dir, 'app_launcher'), [
            '#!/bin/sh',
            'echo "$@" >> ' + log,
            'case "$1" in',
            '  -S) printf "Running apps:\\n\\tabc.Player (' + victim.pid + ')\\n";;',
            '  -k) kill ' + victim.pid + ';;',
            'esac'
        ].join('\n'));
        chmodSync(join(dir, 'app_launcher'), 0o755);
        let script;
        const { shard } = shardWith(cmd => { script = cmd; return Promise.resolve({ exit_code: 0, stdout: '' }); });
        await call(shard, 'POST', 'app/stop', '/api/app/stop?id=abc.Player');
        // async, so this process can reap the killed child (a zombie still has a /proc entry)
        const sh = (cmd) => promisify(execFile)('sh', ['-c', cmd], { env: { ...process.env, PATH: dir + ':' + process.env.PATH } }).then(r => r.stdout.trim());
        const out = await sh(script);
        assert.equal(out, 'CLOSED');
        const calls = readFileSync(log, 'utf8').trim().split('\n');
        assert.ok(calls.indexOf('-t abc.Player') >= 0 && calls.indexOf('-k abc.Player') > calls.indexOf('-t abc.Player'), calls.join('|'));
        // an app that is not running is reported closed without a kill
        writeFileSync(log, '');
        const idle = await sh(script.replace(/abc\.Player/g, 'other.App'));
        assert.equal(idle, 'CLOSED');
        assert.ok(!readFileSync(log, 'utf8').includes('-k'), 'nothing to kill');
    } finally { victim.kill(); rmSync(dir, { recursive: true, force: true }); }
});

test('app control refuses injected ids, protected apps and unknown verbs without running anything', async () => {
    const { shard, ran } = shardWith(() => Promise.resolve({ exit_code: 0, stdout: '' }));
    for (const id of ['', 'a;reboot', 'abc.def%20x', 'x'.repeat(80), '$(id)', 'ab']) {
        const r = await call(shard, 'POST', 'app/restart', '/api/app/restart?id=' + encodeURIComponent(id));
        assert.deepEqual(r, { code: 400, body: { ok: false, reason: 'invalid-app' } }, id);
    }
    for (const id of ['Arn0Lnchr0.svc', 'vetro.core', 'org.tizen.menu-screen', 'com.samsung.tv.home']) {
        const r = await call(shard, 'POST', 'app/stop', '/api/app/stop?id=' + id);
        assert.deepEqual(r, { code: 403, body: { ok: false, reason: 'protected-app' } }, id);
    }
    assert.equal((await call(shard, 'POST', 'app/reboot', '/api/app/reboot?id=abc.def')).handled, false);
    assert.equal((await call(shard, 'GET', 'app/stop', '/api/app/stop?id=abc.def')).handled, false);
    assert.deepEqual(ran, []);
});
