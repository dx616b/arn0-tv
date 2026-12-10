import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
function fixture(t) {
    const base = existsSync('/tmp/opencode') ? '/tmp/opencode' : tmpdir();
    const dir = mkdtempSync(join(base, 'arn0-diagnostics-build-test-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    // Build the real sources/scripts without copying any private developer overrides.
    cpSync(join(root, 'src'), join(dir, 'src'), { recursive: true,
        filter: file => basename(file) !== 'config.local.js' });
    mkdirSync(join(dir, 'scripts'));
    cpSync(join(root, 'scripts'), join(dir, 'scripts'), { recursive: true });
    writeFileSync(join(dir, 'src/js/config.local.js'), 'window.LAUNCHER_LOCAL = { testBuildMarker: true };\n');
    return dir;
}
function build(dir, mode) {
    execFileSync('sh', ['scripts/build.sh', mode], { cwd: dir,
        env: { ...process.env, DEV_LOG_URL: 'http://127.0.0.1:8099/log' }, stdio: 'pipe' });
    const wgt = join(dir, 'dist/Arn0Plus.wgt');
    return {
        names: execFileSync('unzip', ['-Z1', wgt], { encoding: 'utf8' }).split('\n'),
        text: name => execFileSync('unzip', ['-p', wgt, name], { encoding: 'utf8' })
    };
}

test('release WGT includes user-support probes but excludes power experiments and local overrides', t => {
    const pkg = build(fixture(t), 'release');
    assert.ok(pkg.names.includes('js/platform-probe.js'));
    assert.ok(pkg.names.includes('js/render-probe.js'));
    assert.equal(pkg.names.includes('js/platform-probe-experimental.js'), false);
    const html = pkg.text('index.html');
    assert.ok(html.includes('js/platform-probe.js'));
    assert.ok(html.includes('js/render-probe.js'));
    assert.equal(html.includes('js/platform-probe-experimental.js'), false);
    assert.ok(pkg.text('js/platform-probe.js').includes('Platform probe: what APIs this TV exposes'));
    assert.doesNotMatch(pkg.text('js/platform-probe.js'), /function tryScreenOff|power\.turnScreenOff\(/);
    assert.equal(pkg.text('js/config.local.js').includes('testBuildMarker'), false);
    assert.equal(pkg.text('js/config.local.js').includes('devLogUrl'), false);
});

test('local WGT retains the separately loaded experimental power action', t => {
    const pkg = build(fixture(t), 'local');
    assert.ok(pkg.names.includes('js/platform-probe.js'));
    assert.ok(pkg.names.includes('js/render-probe.js'));
    assert.ok(pkg.names.includes('js/platform-probe-experimental.js'));
    const html = pkg.text('index.html');
    assert.ok(html.indexOf('js/platform-probe.js') < html.indexOf('js/platform-probe-experimental.js'));
    assert.ok(pkg.text('js/config.local.js').includes('testBuildMarker'));
});
