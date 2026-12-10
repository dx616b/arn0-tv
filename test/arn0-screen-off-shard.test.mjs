import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const makeShard = require('../shards/arn0-screen-off/index.js');
const manifest = JSON.parse(readFileSync(new URL('../shards/arn0-screen-off/manifest.json', import.meta.url), 'utf8'));
const COMMAND = 'busctl --timeout=3 call org.tizen.system.deviced /Org/Tizen/System/DeviceD/Display org.tizen.system.deviced.display ChangeState s lcdoff';

function call(shard, method, sub) {
    return new Promise(resolve => {
        const res = { writeHead(code) { this.code = code; }, end(body) { resolve({ code: this.code, body: JSON.parse(body) }); } };
        const handled = shard.route({ method, resume() {} }, res, sub);
        if (handled === false) resolve({ handled: false });
    });
}

function shardWith(execute) {
    const ran = [];
    const shard = makeShard({ execute: (cmd, ms) => { ran.push([cmd, ms]); return execute(cmd); } });
    return { shard, ran };
}

test('the manifest asks only for exec and has an id Vetro accepts', () => {
    assert.match(manifest.id, /^[a-z][a-z0-9-]{1,31}$/);
    assert.deepEqual(manifest.permissions, ['exec']);
    assert.equal(manifest.apiVersion, 1);
    assert.equal(manifest.main === undefined || manifest.main === 'index.js', true);
});

test('POST off runs the one fixed Picture Off command and reports ok when the TV answers i 0', async () => {
    const { shard, ran } = shardWith(() => Promise.resolve({ exit_code: 0, stdout: 'i 0\n' }));
    const result = await call(shard, 'POST', 'off');
    assert.deepEqual(result, { code: 200, body: { ok: true } });
    assert.deepEqual(ran, [[COMMAND, 5000]]);
    assert.equal((await call(shard, 'GET', 'status')).body.last.ok, true);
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

test('only POST off and GET status exist; nothing from a request reaches the command', async () => {
    const { shard, ran } = shardWith(() => Promise.resolve({ exit_code: 0, stdout: 'i 0' }));
    assert.equal((await call(shard, 'GET', 'off')).handled, false, 'a GET never turns the screen off');
    assert.equal((await call(shard, 'POST', 'status')).handled, false);
    assert.equal((await call(shard, 'POST', 'exec')).handled, false);
    assert.equal((await call(shard, 'POST', 'off; reboot')).handled, false);
    assert.deepEqual(ran, []);
    const status = (await call(shard, 'GET', 'status')).body;
    assert.equal(status.ok, true);
    assert.equal(status.version, manifest.version);
});

test('npm run pack:shard writes the one-file bundle Vetro installs', () => {
    execFileSync(process.execPath, ['scripts/pack-shard.mjs'], { cwd: new URL('..', import.meta.url).pathname });
    const bundle = JSON.parse(readFileSync(new URL(`../dist/${manifest.id}-${manifest.version}.vplugin`, import.meta.url), 'utf8'));
    assert.equal(bundle.format, 'vetro-plugin');
    assert.equal(bundle.version, 1);
    assert.deepEqual(bundle.manifest, manifest);
    assert.equal(bundle.files['index.js'], readFileSync(new URL('../shards/arn0-screen-off/index.js', import.meta.url), 'utf8'));
    assert.ok(bundle.files['README.md']);
    assert.equal(bundle.files['manifest.json'], undefined, 'the manifest travels beside the files, not in them');
});
