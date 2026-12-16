import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/apps.js', import.meta.url), 'utf8');

function appsApi() {
    const sandbox = {
        window: {},
        findBrand: function (arg) {
            const id = typeof arg === 'string' ? arg : arg.id;
            if (/csfs/.test(id)) return { key: 'samsunghome', label: 'Samsung Home' };
            return null;
        }
    };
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

test('hidden apps stay out, but a product id ending in Test is not a test app', () => {
    const apps = appsApi();
    const moonlight = app('MlWrtcTst1.MoonlightWebRTCTest', 'Moonlight WebRTC Client');
    assert.equal(apps.isConsumer(moonlight), true);
    assert.equal(apps.allSorted([moonlight], false)[0].id, moonlight.id);
    assert.equal(apps.isConsumer(app('rJeHak5zRg.Spotify', 'Spotify', false)), false);
    assert.equal(apps.allSorted([app('rJeHak5zRg.Spotify', 'Spotify', false)], true).length, 0);
    assert.equal(apps.isConsumer(app('org.example.Test', 'Test App')), false);
});

test('system reverse-domain ids, internal apps and noise stay out', () => {
    const apps = appsApi();
    assert.equal(apps.isConsumer(app('org.tizen.volume-setting', 'Volume')), false);
    assert.equal(apps.isConsumer(app('com.samsung.tv.ep-dataservice-app', 'Data')), false);
    assert.equal(apps.isConsumer(app('org.example.updater-service', 'Updater Service')), false);
    assert.equal(apps.isConsumer(app('adplatform.ADPlayer', 'ADPlayer')), false);
});

test('app items retain the installed version for icon/grid cache invalidation', () => {
    const apps = appsApi();
    const items = apps.allSorted([{ ...app('org.omegatube.app', 'OmegaTube'), version: '2.0', iconPath: '/icons/app.png' }], false);
    assert.equal(items[0].version, '2.0');
    assert.equal(items[0].iconPath, '/icons/app.png');
});

test('Samsung Home is listed under its brand name, and TV Settings only when built-ins are asked for', () => {
    const apps = appsApi();
    const installed = [app('com.samsung.tv.csfs', 'csfs'), app('org.omegatube.app', 'OmegaTube')];
    const plain = apps.allSorted(installed, false);
    assert.deepEqual(plain.map((i) => i.label), ['OmegaTube', 'Samsung Home']);
    const withBuiltins = apps.allSorted(installed, false, true);
    assert.deepEqual(withBuiltins.map((i) => i.kind).sort(), ['app', 'app', 'tvsettings']);
});


test('a pinned app whose id changed is found by its saved label', () => {
    const apps = appsApi();
    const installed = [app('MoonLightS.MoonlightWasm', 'Moonlight'), app('rJeHak5zRg.Spotify', 'Spotify')];
    const items = apps.curated(installed, { apps: [{ id: 'OldPkg.Moonlight', label: 'Moonlight' }] });
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'MoonLightS.MoonlightWasm');
    assert.equal(items[0].label, 'Moonlight');
});

test('saved labels match app names with extra words, but prefer the exact id', () => {
    const apps = appsApi();
    const moved = apps.curated([app('NewPkg.Moonlight', 'Moonlight Game Streaming')], {
        apps: [{ id: 'OldPkg.Moonlight', label: 'Moonlight' }]
    });
    assert.equal(moved[0].id, 'NewPkg.Moonlight');
    const both = apps.curated([
        app('OldPkg.Moonlight', 'Moonlight'),
        app('NewPkg.Moonlight', 'Moonlight')
    ], { apps: [{ id: 'OldPkg.Moonlight', label: 'Moonlight' }] });
    assert.equal(both[0].id, 'OldPkg.Moonlight');
    const unrelated = apps.curated([app('NewPkg.Other', 'Other')], {
        apps: [{ id: 'OldPkg.Moonlight', label: 'Moonlight' }]
    });
    assert.equal(unrelated.length, 0);
});

test('a pinned app whose id changed can fall back to its saved brand', () => {
    const apps = appsApi();
    const items = apps.curated([app('com.samsung.tv.csfs', 'csfs')], {
        apps: [{ id: 'OldPkg.Home', label: 'Samsung Home', brand: 'samsunghome' }]
    });
    assert.equal(items.length, 1);
    assert.equal(items[0].label, 'Samsung Home');
});
