import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createLauncherSandbox } from './harness.mjs';

const homeSource = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
const prefsSource = readFileSync(new URL('../src/js/prefs.js', import.meta.url), 'utf8');

test('new shelf preferences keep Consoles as the non-breaking default', function () {
    var ctx = createLauncherSandbox();
    var prefs = ctx.Prefs.get();
    assert.equal(prefs.appsVisible, true);
    assert.equal(prefs.shelfLabelsVisible, true);
    assert.equal(prefs.shelfLabel, 'Devices');
    assert.equal(prefs.shelfMode, 'consoles');
    assert.equal(prefs.quickRows, 1);
    assert.deepEqual(Array.from(prefs.quickPicks), []);
    assert.equal(prefs.quickAllAppsPosition, null);
});

test('clock layout and wallpaper dimming have readable defaults', function () {
    var ctx = createLauncherSandbox();
    var prefs = ctx.Prefs.get();
    assert.equal(prefs.appearance.clockSize, 'normal');
    assert.equal(prefs.appearance.clockPosition, 'center');
    assert.equal(prefs.vetro.enabled, false);
    assert.equal(prefs.vetro.port, 0);
    assert.equal(prefs.vetro.processRanking, false);
    assert.deepEqual(JSON.parse(JSON.stringify(prefs.homeHeader)), {
        clock: { position: 2, visible: true },
        weather: { position: 1, visible: true },
        music: { position: 3, visible: true }
    });
    assert.equal(prefs.wallpaper.dim, 0);
    assert.deepEqual(JSON.parse(JSON.stringify(prefs.wallpaper.excludedLive)), []);
});

test('all new appearance and Home visibility preferences survive a reload', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            wallpaper: { dim: 0.36 },
            appearance: {
                showClock: false,
                clockSize: 'large',
                clockPosition: 'right',
                homePlate: false,
                vetroPort: 9005,
                processSource: 'vetro'
            },
            appsVisible: false,
            shelfLabelsVisible: false,
            quickAllAppsPosition: 0
        }
    });
    var prefs = ctx.Prefs.get();
    assert.equal(prefs.wallpaper.dim, 0.36);
    assert.equal(prefs.appearance.showClock, false);
    assert.equal(prefs.appearance.clockSize, 'large');
    assert.equal(prefs.appearance.clockPosition, 'right');
    assert.equal(prefs.homeHeader.clock.position, 3);
    assert.equal(prefs.homeHeader.clock.visible, false);
    assert.equal(prefs.homeHeader.weather.position, 1);
    assert.equal(prefs.homeHeader.music.position, 2);
    assert.equal(prefs.appearance.homePlate, false);
    assert.equal(prefs.vetro.enabled, true, 'existing Vetro-backed features migrate enabled');
    assert.equal(prefs.vetro.port, 9005);
    assert.equal(prefs.vetro.processRanking, true);
    assert.equal(prefs.appsVisible, false);
    assert.equal(prefs.shelfLabelsVisible, false);
    assert.equal(prefs.quickAllAppsPosition, 0);
});

test('custom shelf name is trimmed, bounded, and restored', function () {
    var ctx = createLauncherSandbox({
        prefs: { shelfLabel: '  My home theatre devices with a long name  ' }
    });
    assert.equal(ctx.Prefs.get().shelfLabel, 'My home theatre devices');

    assert.match(homeSource, /function setShelfLabel\(label\)[\s\S]*slice\(0, 24\).trim\(\)/);
    assert.match(homeSource, /shelfLabel: shelfLabel,[\s\S]*setShelfLabel: setShelfLabel/);
});

test('legacy and invalid Vetro settings migrate to safe central defaults', function () {
    var legacy = createLauncherSandbox({ prefs: { appearance: { vetroPort: 80, processSource: 'unknown' } } });
    assert.equal(legacy.Prefs.get().vetro.port, 0);
    assert.equal(legacy.Prefs.get().vetro.enabled, false);
    assert.equal(legacy.Prefs.get().vetro.processRanking, false);

    var invalid = createLauncherSandbox({ prefs: { vetro: { enabled: 'yes', port: 80, processRanking: 'yes' } } });
    assert.equal(invalid.Prefs.get().vetro.enabled, false);
    assert.equal(invalid.Prefs.get().vetro.port, 0);
    assert.equal(invalid.Prefs.get().vetro.processRanking, false);
});

test('Top Home positions and visibility load independently of appearance settings', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            homeHeader: {
                clock: { position: 1, visible: false },
                weather: { position: 3, visible: true },
                music: { position: 2, visible: false }
            }
        }
    });
    assert.deepEqual(JSON.parse(JSON.stringify(ctx.Prefs.get().homeHeader)), {
        clock: { position: 1, visible: false },
        weather: { position: 3, visible: true },
        music: { position: 2, visible: false }
    });
});

test('excluded Live photos persist as small metadata records', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            wallpaper: {
                excludedLive: [
                    { key: 'bing:2026-12-01', file: 'https://images.example/a.jpg', title: 'Winter sky', source: 'bing' },
                    null,
                    { key: 'nasa:invalid', file: 7 }
                ]
            }
        }
    });
    assert.deepEqual(JSON.parse(JSON.stringify(ctx.Prefs.get().wallpaper.excludedLive)), [
        { key: 'bing:2026-12-01', file: 'https://images.example/a.jpg', title: 'Winter sky', source: 'bing' },
        { key: 'nasa:invalid', file: '7', title: '', source: '' }
    ]);
});

test('existing console preferences survive the new shelf settings', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            inputs: [{ hdmi: 2, label: 'PlayStation', brand: 'playstation' }]
        }
    });
    var prefs = ctx.Prefs.get();
    assert.equal(prefs.shelfMode, 'consoles');
    assert.equal(prefs.inputs[0].hdmi, 2);
    assert.equal(prefs.inputs[0].label, 'PlayStation');
});

test('live provider shortcut artwork uses that provider cached pick', function () {
    var ctx = createLauncherSandbox();
    ctx.LiveState.pickCatalog['nasa:today'] = {
        key: 'nasa:today', source: 'nasa', thumb: 'https://images.example/nasa-thumb.jpg', file: 'https://images.example/nasa.jpg'
    };
    ctx.LiveState.pickCatalog['bing:today'] = {
        key: 'bing:today', source: 'bing', thumb: 'https://images.example/bing-thumb.jpg', file: 'https://images.example/bing.jpg'
    };
    assert.equal(ctx.LiveWallpaper.providerPreview('nasa').key, 'nasa:today');
    assert.equal(ctx.LiveWallpaper.providerPreview('bing').thumb, 'https://images.example/bing-thumb.jpg');
});

test('Mix quick-pick artwork warms from an enabled source without selecting Mix', async function () {
    var ctx = createLauncherSandbox();
    var originalProvider = ctx.Prefs.get().wallpaper.liveProvider;
    var fills = [];
    ctx.LiveState.pickCatalog = {};
    ctx.LiveFill.fillSourceQueue = function (source, count) {
        fills.push({ source: source, count: count });
        ctx.LiveState.pickCatalog[source + ':preview'] = {
            key: source + ':preview', source: source,
            thumb: 'https://images.example/' + source + '-thumb.jpg',
            file: 'https://images.example/' + source + '.jpg'
        };
        return Promise.resolve();
    };
    var preview = await ctx.LiveWallpaper.warmProviderPreview('mix');
    assert.ok(preview && preview.thumb);
    assert.ok(fills.length > 0);
    assert.ok(fills[0].source !== 'mix', 'Mix artwork comes from one of its enabled providers');
    assert.equal(fills[0].count, 1);
    assert.equal(ctx.Prefs.get().wallpaper.liveProvider, originalProvider, 'warming artwork does not change the active provider');
});

test('Navidrome random is selectable from the Navidrome Quick pick submenu', function () {
    const start = homeSource.indexOf('    function quickPickFullLabel(item) {');
    const end = homeSource.indexOf('\n    function quickPickBadge(', start);
    const ctx = {};
    vm.runInNewContext(homeSource.slice(start, end) + '\nthis.quickPickFullLabel = quickPickFullLabel;', ctx);
    assert.equal(ctx.quickPickFullLabel({ type: 'navidrome-random' }), 'Navidrome · Random tracks');
    assert.match(homeSource, /label: 'Navidrome',[\s\S]*run: openQuickNavidrome/);
    assert.match(homeSource, /function openQuickNavidrome\(\)[\s\S]*label: 'Random tracks'[\s\S]*type: 'navidrome-random'/);
    assert.match(homeSource, /pick\.type === 'navidrome-random'[\s\S]*Music\.setSource\('random'\)/);
    assert.match(prefsSource, /'navidrome-random'/);
});

test('Mix is offered as a Live provider Quick pick and turns on free sources when selected', function () {
    assert.match(homeSource, /function openQuickLiveProviders\(\)[\s\S]*concat\(\['mix'\]\)/);
    assert.match(homeSource, /function ensureMixRoster\(\)[\s\S]*\['bing', 'nasa', 'wallhaven'\][\s\S]*setMixSource/);
    assert.match(homeSource, /pick\.provider === 'mix'\) ensureMixRoster\(\)/);
});

test('quick shelf choices load and ignore unsupported shortcut kinds', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            shelfMode: 'quick',
            quickRows: 2,
            quickPicks: [
                { type: 'app', id: 'netflix', label: 'Netflix' },
                { type: 'radio', id: 'jazz', label: 'Jazz' },
                { type: 'radio-list', id: 'yourlist', label: 'Your list' },
                { type: 'soma', id: 'groove-salad', label: 'SomaFM · Groove Salad' },
                { type: 'navidrome-random', label: 'Random tracks' },
                { type: 'live-provider', provider: 'bing', label: 'Live · Bing' },
                { type: 'console', hdmi: 2, label: 'PlayStation' },
                { type: 'screensaver', label: 'Screen saver' },
                { type: 'tvsettings', id: 'arn0:tvsettings', label: 'TV Settings' },
                { type: 'samsung-home', label: 'Samsung Home' },
                { type: 'other', id: 'invalid' }
            ]
        }
    });
    var prefs = ctx.Prefs.get();
    assert.equal(prefs.shelfMode, 'quick');
    assert.equal(prefs.quickRows, 2);
    assert.deepEqual(Array.from(prefs.quickPicks, function (item) { return item.type; }),
        ['app', 'radio', 'radio-list', 'soma', 'navidrome-random', 'live-provider', 'console', 'screensaver', 'tvsettings', 'samsung-home']);
});
