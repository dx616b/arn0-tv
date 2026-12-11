import test from 'node:test';
import assert from 'node:assert/strict';
import { createLauncherSandbox } from './harness.mjs';

function wall(ctx) {
    return ctx.Prefs.get().wallpaper;
}

function keys(list) {
    // Arrays from the vm realm are not deepStrictEqual-compatible with host arrays.
    return Array.prototype.slice.call(list).join(',');
}

test('legacy single Bing + all mixEnabled migrates to Bing only', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            wallpaper: {
                mode: 'live',
                liveProvider: 'bing',
                mixEnabled: {
                    bing: true, nasa: true, wikimedia: true, unsplash: true, immich: true
                },
                livePool: 'small',
                interval: '15m',
                random: true
            }
        }
    });
    assert.equal(wall(ctx).liveMultiSelect, true);
    assert.equal(ctx.LiveWallpaper.provider(), 'bing');
    assert.equal(keys(ctx.LiveWallpaper.enabledSourceKeys()), 'bing');
    assert.equal(ctx.LiveWallpaper.mixModeOn(), false);
});

test('Mix On keeps roster; toggling a second source stays Mix', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            wallpaper: {
                mode: 'live',
                liveProvider: 'mix',
                mixEnabled: {
                    bing: true, nasa: false, wikimedia: false, unsplash: false, immich: false
                },
                liveMultiSelect: true,
                livePool: 'small',
                interval: '15m',
                random: true
            }
        }
    });
    assert.equal(ctx.LiveWallpaper.mixModeOn(), true);
    assert.equal(ctx.LiveWallpaper.setMixSource('nasa', true), true);
    assert.equal(ctx.LiveWallpaper.provider(), 'mix');
    assert.equal(keys(ctx.LiveWallpaper.enabledSourceKeys().slice().sort()), 'bing,nasa');
    assert.equal(keys(ctx.LiveWallpaper.mixSources()), 'Bing,NASA APOD');
});

test('Mix Off radio picks one source without clearing Mix roster', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            wallpaper: {
                mode: 'live',
                liveProvider: 'mix',
                mixEnabled: {
                    bing: true, nasa: true, wikimedia: false, unsplash: false, immich: false
                },
                liveMultiSelect: true,
                livePool: 'small',
                interval: '15m',
                random: true
            }
        }
    });
    assert.equal(ctx.LiveWallpaper.setMixMode(false), false);
    assert.equal(ctx.LiveWallpaper.provider(), 'bing');
    assert.equal(ctx.LiveWallpaper.setSoloProvider('nasa'), 'nasa');
    assert.equal(ctx.LiveWallpaper.provider(), 'nasa');
    // Roster still has both for when Mix turns back on.
    assert.equal(keys(ctx.LiveWallpaper.enabledSourceKeys().slice().sort()), 'bing,nasa');
});

test('refuses to disable the last Mix source', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            wallpaper: {
                mode: 'live',
                liveProvider: 'mix',
                mixEnabled: {
                    bing: false, nasa: true, wikimedia: false, unsplash: false, immich: false
                },
                liveMultiSelect: true,
                livePool: 'small',
                interval: '15m',
                random: true
            }
        }
    });
    assert.equal(ctx.LiveWallpaper.setMixSource('nasa', false), true); // still on
    assert.equal(ctx.LiveWallpaper.mixSourceOn('nasa'), true);
    assert.equal(keys(ctx.LiveWallpaper.enabledSourceKeys()), 'nasa');
});

test('PROVIDERS still includes mix for runtime; UI filters it', function () {
    var ctx = createLauncherSandbox();
    var list = Array.prototype.slice.call(ctx.LiveWallpaper.PROVIDERS);
    var keyList = list.map(function (p) { return p.key; }).join(',');
    assert.ok(keyList.indexOf('mix') >= 0);
    assert.ok(keyList.indexOf('bing') >= 0);
    assert.ok(keyList.indexOf('wallhaven') >= 0);
});

test('SS selectLiveProvider changes focus only; Settings Mix roster stays', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            wallpaper: {
                mode: 'live',
                liveProvider: 'mix',
                mixEnabled: {
                    bing: true, nasa: true, wikimedia: false, unsplash: false, immich: false
                },
                liveMultiSelect: true,
                livePool: 'small',
                interval: '15m',
                random: true
            }
        }
    });
    var list = Array.prototype.slice.call(ctx.LiveWallpaper.switchableProviders());
    assert.equal(list.join(','), 'bing,nasa,wikimedia,wallhaven,mix');
    assert.equal(ctx.LiveWallpaper.selectLiveProvider('nasa'), 'nasa');
    assert.equal(ctx.LiveWallpaper.provider(), 'nasa');
    assert.equal(keys(ctx.LiveWallpaper.enabledSourceKeys().slice().sort()), 'bing,nasa');
    assert.equal(ctx.LiveWallpaper.selectLiveProvider('mix'), 'mix');
    assert.equal(ctx.LiveWallpaper.provider(), 'mix');
    assert.equal(keys(ctx.LiveWallpaper.enabledSourceKeys().slice().sort()), 'bing,nasa');
    assert.equal(keys(ctx.LiveWallpaper.readyMixKeys().slice().sort()), 'bing,nasa');
});

test('a solo Screen Saver provider survives sync even when it is off in the Mix roster', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            wallpaper: {
                mode: 'live',
                liveProvider: 'bing',
                mixEnabled: {
                    bing: true, nasa: true, wikimedia: false, wallhaven: false,
                    unsplash: false, immich: false, photos: false
                },
                liveMultiSelect: true,
                livePool: 'small',
                interval: '15m',
                random: true
            }
        }
    });
    assert.ok(keys(ctx.LiveWallpaper.switchableProviders()).indexOf('wallhaven') >= 0);
    assert.equal(ctx.LiveWallpaper.selectLiveProvider('wallhaven'), 'wallhaven');
    assert.equal(ctx.LiveWallpaper.provider(), 'wallhaven');
    assert.equal(ctx.LiveWallpaper.mixSourceOn('wallhaven'), false, 'Screen Saver does not edit Mix settings');
    assert.equal(ctx.LiveWallpaper.syncLiveProvider(), false);
    assert.equal(ctx.LiveWallpaper.provider(), 'wallhaven', 'sync preserves a configured solo provider');
    assert.equal(keys(ctx.LiveWallpaper.enabledSourceKeys().slice().sort()), 'bing,nasa');

    const reopened = createLauncherSandbox({
        prefs: {
            wallpaper: {
                mode: 'live', liveProvider: 'wallhaven', liveMultiSelect: true,
                mixEnabled: {
                    bing: true, nasa: true, wikimedia: false, wallhaven: false,
                    unsplash: false, immich: false, photos: false
                },
                livePool: 'small', interval: '15m', random: true
            }
        }
    });
    assert.equal(reopened.LiveWallpaper.provider(), 'wallhaven', 'startup sync must not reset the saved solo provider');
});

test('solo providers that need setup stay selected so their settings can be configured', function () {
    ['unsplash', 'immich'].forEach(function (provider) {
        var ctx = createLauncherSandbox({
            prefs: {
                wallpaper: {
                    mode: 'live',
                    liveProvider: 'bing',
                    mixEnabled: {
                        bing: true, nasa: true, wikimedia: true, wallhaven: false,
                        unsplash: true, immich: true, photos: false
                    },
                    livePool: 'small', interval: '15m', random: true
                }
            }
        });
        assert.equal(ctx.LiveWallpaper.setSoloProvider(provider), provider);
        assert.equal(ctx.LiveWallpaper.needsSetup(), true, 'the selected provider needs its own credentials');
        assert.equal(ctx.LiveWallpaper.syncLiveProvider(), false, 'sync must not replace it with an enabled fallback');
        assert.equal(ctx.LiveWallpaper.provider(), provider);

        var reopened = createLauncherSandbox({
            prefs: {
                wallpaper: {
                    mode: 'live', liveProvider: provider,
                    mixEnabled: {
                        bing: true, nasa: true, wikimedia: true, wallhaven: false,
                        unsplash: true, immich: true, photos: false
                    },
                    livePool: 'small', interval: '15m', random: true
                }
            }
        });
        assert.equal(reopened.LiveWallpaper.provider(), provider, 'startup must preserve the choice to configure');
        assert.equal(reopened.LiveWallpaper.needsSetup(), true);
    });
});

test('sync does not force Mix from chip count when Mix is Off', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            wallpaper: {
                mode: 'live',
                liveProvider: 'bing',
                mixEnabled: {
                    bing: true, nasa: true, wikimedia: false, unsplash: false, immich: false
                },
                liveMultiSelect: true,
                livePool: 'small',
                interval: '15m',
                random: true
            }
        }
    });
    assert.equal(wall(ctx).liveProvider, 'bing');
    assert.equal(ctx.LiveWallpaper.mixModeOn(), false);
    assert.equal(ctx.LiveWallpaper.syncLiveProvider(), false);
    assert.equal(wall(ctx).liveProvider, 'bing');
    assert.equal(keys(ctx.LiveWallpaper.enabledSourceKeys().slice().sort()), 'bing,nasa');
});

test('selectLiveProvider keeps source queues and cursors (resume)', function () {
    var ctx = createLauncherSandbox({
        prefs: {
            wallpaper: {
                mode: 'live',
                liveProvider: 'bing',
                mixEnabled: {
                    bing: true, nasa: true, wikimedia: false, unsplash: false, immich: false
                },
                liveMultiSelect: true,
                livePool: 'small',
                interval: '15m',
                random: true
            }
        }
    });
    var S = ctx.LiveState;
    var bingQ = {
        key: 'bing:warm',
        title: 'Warm Bing',
        file: 'https://example.test/bing-warm-long-enough.jpg',
        source: 'bing'
    };
    var nasaQ = {
        key: 'nasa:warm',
        title: 'Warm NASA',
        file: 'https://example.test/nasa-warm-long-enough.jpg',
        source: 'nasa'
    };
    S.stream.queues.bing.buf = [bingQ];
    S.stream.queues.nasa.buf = [nasaQ];
    S.stream.bing = 3;
    S.stream.nasa = 5;
    S.stream.plan = [bingQ, nasaQ];
    S.pickCatalog[bingQ.key] = bingQ;
    S.pickCatalog[nasaQ.key] = nasaQ;

    assert.equal(ctx.LiveWallpaper.selectLiveProvider('nasa'), 'nasa');
    assert.equal(S.stream.queues.bing.buf.length, 1);
    assert.equal(S.stream.queues.nasa.buf.length, 1);
    assert.equal(S.stream.bing, 3);
    assert.equal(S.stream.nasa, 5);
    assert.ok(S.pickCatalog[bingQ.key]);
    assert.ok(S.pickCatalog[nasaQ.key]);
    // Solo focus keeps only that source’s planned rows.
    assert.deepEqual(S.stream.plan.map(function (w) { return w.key; }), ['nasa:warm']);

    assert.equal(ctx.LiveWallpaper.selectLiveProvider('bing'), 'bing');
    assert.equal(S.stream.queues.bing.buf.length, 1);
    assert.equal(S.stream.bing, 3);
    // Plan kept only the NASA row while focused there; Bing resumes from its warm queue.
    assert.deepEqual(S.stream.plan, []);
});
