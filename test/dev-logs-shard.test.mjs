import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = name => readFileSync(new URL(`../shards/dev-logs/${name}`, import.meta.url), 'utf8');
const manifest = JSON.parse(source('manifest.json'));

test('Dev logs manifest is a Vetro shard with explicit exec permission', () => {
    assert.equal(manifest.id, 'dev-logs');
    assert.equal(manifest.name, 'Dev logs');
    assert.deepEqual(manifest.permissions, ['exec']);
    assert.equal(manifest.apiVersion, 1);
    assert.equal(manifest.ui.label, 'Dev logs');
});

test('Dev logs accepts only the documented, fixed export profiles', () => {
    assert.match(source('index.js'), /var PROFILES = \{ core: 1, apps: 1, full: 1 \}/);
    assert.match(source('README.md'), /System log files are never deleted or truncated/);
});

test('Dev logs packs into a downloadable one-file Vetro plugin', () => {
    execFileSync(process.execPath, ['scripts/pack-shard.mjs', 'dev-logs'], { cwd: root });
    const bundle = JSON.parse(readFileSync(new URL(`../dist/${manifest.id}-${manifest.version}.vplugin`, import.meta.url), 'utf8'));
    assert.equal(bundle.format, 'vetro-plugin');
    assert.equal(bundle.version, 1);
    assert.deepEqual(bundle.manifest, manifest);
    for (const name of ['index.js', 'ui.html', 'ready.html', 'README.md']) {
        assert.equal(bundle.files[name], source(name));
    }
    assert.equal(bundle.files['manifest.json'], undefined);
});
