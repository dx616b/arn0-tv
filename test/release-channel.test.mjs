import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('npm prerelease metadata and numeric Tizen version describe the same base version', () => {
    const pkg = JSON.parse(read('package.json'));
    const lock = JSON.parse(read('package-lock.json'));
    const widgetVersion = read('src/config.xml').match(/<widget\b[^>]*\bversion="([^"]+)"/s)[1];
    assert.match(widgetVersion, /^\d+\.\d+\.\d+$/);
    assert.equal(pkg.version.split('-')[0], widgetVersion);
    assert.equal(lock.version, pkg.version);
    assert.equal(lock.packages[''].version, pkg.version);
});

test('release-candidate metadata prevents a competing rolling main release', () => {
    const workflow = read('.github/workflows/build.yml');
    assert.ok(workflow.includes('is_prerelease: ${{ steps.pkg.outputs.is_prerelease }}'));
    assert.ok(workflow.includes('needs.build.outputs.is_prerelease != \'true\''));
    assert.ok(workflow.includes('require("./package.json").version.includes("-")'));
});

test('versioned beta tags are prereleases and must not replace the stable latest release', () => {
    const workflow = read('.github/workflows/build.yml');
    const publish = workflow.slice(workflow.indexOf('- name: Publish versioned release (tag)'));
    assert.ok(publish.includes("prerelease: ${{ contains(github.ref_name, '-') }}"));
    assert.ok(publish.includes("make_latest: ${{ contains(github.ref_name, '-') && 'false' || 'true' }}"));
});
