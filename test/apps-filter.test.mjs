import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/apps.js', import.meta.url), 'utf8');

function appsApi() {
    const sandbox = { window: {}, findBrand: function () { return null; } };
    vm.runInNewContext(source, sandbox, { filename: 'apps.js' });
    return sandbox.window.Apps;
}

function app(id, name, show) {
    return { id: id, name: name, show: show !== false };
}

test('community apps with reverse-domain ids are listed', () => {
    const apps = appsApi();
    assert.equal(apps.isConsumer(app('org.omegatube.app', 'OmegaTube')), true);
});

test('store and numeric ids are still listed', () => {
    const apps = appsApi();
    assert.equal(apps.isConsumer(app('rJeHak5zRg.Spotify', 'Spotify')), true);
    assert.equal(apps.isConsumer(app('3201907018807', 'YouTube')), true);
});

test('system reverse-domain ids, hidden apps and noise stay out', () => {
    const apps = appsApi();
    assert.equal(apps.isConsumer(app('org.tizen.volume-setting', 'Volume')), false);
    assert.equal(apps.isConsumer(app('com.samsung.tv.ep-dataservice-app', 'Data')), false);
    assert.equal(apps.isConsumer(app('org.omegatube.app', 'OmegaTube', false)), false);
    assert.equal(apps.isConsumer(app('org.example.updater-service', 'Updater Service')), false);
});
