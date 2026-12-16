/* App listing, filtering and launching on top of tizen.application. */
(function () {
    'use strict';

    // Samsung's `show` flag still lets many services through (e.g. ep-dataservice-app).
    // Store apps have ids like "AbCdEfGhIj.Name"; a few consumer apps ship preinstalled with system ids.
    var STORE_ID = /^[A-Za-z0-9]{10}\.[A-Za-z0-9_-]+$/;
    var NUMERIC_ID = /^\d{9,13}$/;
    // Community / sideloaded packages (Apps2Samsung etc.) use reverse-domain ids, e.g. "org.omegatube.app".
    var COMMUNITY_ID = /^[a-z][a-z0-9-]*(\.[A-Za-z0-9_-]+){2,}$/;
    var SYSTEM_ID = /^(org\.tizen|com\.samsung|com\.sec|tizen|org\.volt|com\.lge)\b/i;
    var PRELOADED = [
        'org.tizen.netflix-app', 'org.tizen.primevideo', 'org.tizen.apple.apple-music',
        'org.tizen.browser', 'com.samsung.tv.aria-video',
        'com.samsung.tv.coba.livetv', 'org.tizen.tv-viewer', 'com.samsung.tv.csfs'
    ];
    var INTERNAL = [
        'adplatform.ADPlayer', 'WykOS4t4F0.cmsWebApp', '25emanual3.emanual',
        'ZODRT12q2l.WebAccountExtension', 'ByJlgt0XeD.CastSettingsApp', 'tv6pbVMQFF.PrivacyChoices',
        '2022ePop01.SmartTV', 'w2VwCK465D.OTApp', 'J9fZJDMi1v.SecurityCenter'
    ];
    // Match "test" as a standalone name/id segment, not inside a legitimate product id such as
    // Moonlight WebRTC's "MoonlightWebRTCTest".
    var NOISE = /service|worker|preview|promotion|plugin|launcher|(^|[^a-z0-9])test($|[^a-z0-9])|sdk|^ep[ -]|factory|daemon|dummy|agent|e-?manual|account|adplayer|privacy|security/i;

    function withTimeout(promise, ms, what) {
        return new Promise(function (resolve, reject) {
            var timer = setTimeout(function () { reject(new Error(what + ': the TV did not respond')); }, ms);
            promise.then(function (v) { clearTimeout(timer); resolve(v); },
                function (e) { clearTimeout(timer); reject(e); });
        });
    }

    function selfAppId() {
        try {
            return tizen.application.getCurrentApplication().appInfo.id;
        } catch (e) {
            return null;
        }
    }

    function getInstalledApps() {
        return withTimeout(new Promise(function (resolve, reject) {
            tizen.application.getAppsInfo(resolve, reject);
        }), 8000, 'App list');
    }

    function launch(appId) {
        return withTimeout(new Promise(function (resolve, reject) {
            tizen.application.launch(appId, resolve, reject);
        }), 8000, 'Launch');
    }

    // Launch with ApplicationControl (needed for Samsung Settings / Smart Hub entry points).
    function launchAppControl(appId, control) {
        return withTimeout(new Promise(function (resolve, reject) {
            tizen.application.launchAppControl(control, appId, resolve, reject, null);
        }), 8000, 'Launch');
    }

    function tvSettingsItem(entry) {
        entry = entry || {};
        var brand = findBrand(entry.brand || 'tvsettings');
        return {
            kind: 'tvsettings',
            id: 'arn0:tvsettings',
            action: 'tvsettings',
            label: entry.label || 'TV Settings',
            brand: brand,
            iconPath: ''
        };
    }

    /*
     * Samsung Settings is not opened with a plain launch of com.samsung.tv.coba.setting
     * (headless / no UI). The working path is ApplicationControl → org.tizen.menu with a
     * region menu.json. Try ATSC then DVB, then a bare menu launch, then Quick Settings.
     */
    function openTvSettings() {
        if (!window.tizen || !tizen.ApplicationControl) {
            return Promise.reject(new Error('ApplicationControl unavailable'));
        }
        var data = [new tizen.ApplicationControlData('__K_EX_FORCE_BOOST', ['enable'])];
        var uris = [
            '/opt/apps/org.tizen.menu/res/json/ATSC/menu.json',
            '/opt/apps/org.tizen.menu/res/json/DVB/menu.json',
            null
        ];
        var i = 0;
        function tryNext() {
            if (i >= uris.length) {
                return launch('com.samsung.tv.quicksetting');
            }
            var uri = uris[i++];
            var control = new tizen.ApplicationControl(
                'http://tizen.org/appcontrol/operation/default',
                uri,
                null,
                null,
                data
            );
            return launchAppControl('org.tizen.menu', control).catch(function () {
                return tryNext();
            });
        }
        return tryNext();
    }

    function isConsumer(app) {
        if (PRELOADED.indexOf(app.id) >= 0) return true;
        if (!app.show || INTERNAL.indexOf(app.id) >= 0) return false;
        var community = COMMUNITY_ID.test(app.id) && !SYSTEM_ID.test(app.id);
        if (!STORE_ID.test(app.id) && !NUMERIC_ID.test(app.id) && !community) return false;
        return !NOISE.test(app.name + ' ' + app.id);
    }

    // Everything launchable with a name, minus ourselves. Curated entries match against this,
    // so any app can still be pinned by id even if the consumer filter hides it.
    function launchable(apps) {
        var self = selfAppId();
        var seen = {};
        return apps.filter(function (a) {
            if (!a.name || a.id === self || seen[a.id]) return false;
            seen[a.id] = true;
            return true;
        });
    }

    function matchingLabel(app, label) {
        if (!label) return false;
        var wanted = String(label).trim().toLowerCase();
        if (!wanted) return false;
        var name = String(app.name || '').trim().toLowerCase();
        if (name === wanted || shortName(app.name || '').trim().toLowerCase() === wanted) return true;
        var escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp('(^|[^a-z0-9])' + escaped + '([^a-z0-9]|$)').test(name);
    }

    // A pinned app can change its id after an update or when installed from another package
    // build (e.g. Moonlight). If the stored id is gone, fall back to the saved match regex,
    // label or brand instead of dropping the tile.
    function staleCandidates(apps, entry, used) {
        var re = entry.match ? new RegExp(entry.match, 'i') : null;
        var free = apps.filter(function (a) { return !used[a.id]; });
        var byName = free.filter(function (a) {
            return (re && (re.test(a.id) || re.test(a.name))) || matchingLabel(a, entry.label);
        });
        if (byName.length) return byName;
        if (!entry.brand) return [];
        return free.filter(function (a) {
            var brand = findBrand(a);
            return brand && brand.key === entry.brand;
        });
    }

    function curated(apps, cfg) {
        var used = {};
        var out = [];
        (cfg.apps || []).forEach(function (entry) {
            if (entry.action === 'tvsettings') {
                out.push(tvSettingsItem(entry));
                return;
            }
            var re = entry.match ? new RegExp(entry.match, 'i') : null;
            var candidates = apps.filter(function (a) {
                if (used[a.id]) return false;
                if (entry.id) return a.id === entry.id;
                return re && (re.test(a.id) || re.test(a.name));
            });
            if (!candidates.length && entry.id) candidates = staleCandidates(apps, entry, used);
            // Prefer a visible consumer app when several match (e.g. Netflix and a Netflix service).
            var app = candidates.find(isConsumer) || candidates[0];
            if (app) {
                used[app.id] = true;
                out.push(toItem(app, entry));
            }
        });
        return out;
    }

    // withBuiltins: also list TV Settings, which is an action rather than an installed app.
    function allSorted(apps, showEverything, withBuiltins) {
        var items = apps
            .filter(function (a) { return showEverything ? a.show : isConsumer(a); })
            .map(function (a) { return toItem(a, {}); });
        if (withBuiltins) items.push(tvSettingsItem({}));
        return items.sort(function (x, y) { return x.label.localeCompare(y.label); });
    }

    // Store names often carry a tagline: "Spotify - Music and Podcasts", "TF1+ : Streaming, …"
    function shortName(name) {
        return name.split(/\s+[-:|–]\s+/)[0].trim() || name;
    }

    function iconPadFor(app, entry) {
        if (entry && entry.iconPad) return entry.iconPad;
        var apps = (window.LAUNCHER_CONFIG && window.LAUNCHER_CONFIG.apps) || [];
        for (var i = 0; i < apps.length; i++) {
            var e = apps[i];
            if (!e.iconPad) continue;
            if (e.id && e.id === app.id) return e.iconPad;
            if (e.match) {
                var re = new RegExp(e.match, 'i');
                if (re.test(app.id) || re.test(app.name || '')) return e.iconPad;
            }
        }
        return null;
    }

    function toItem(app, entry) {
        var brand = entry.brand ? findBrand(entry.brand) : findBrand(app);
        // Live TV's system name is often "tv-viewer"; keep the Home label as "TV".
        var label = (brand && brand.key === 'livetv')
            ? 'TV'
            : (entry.label || (brand && brand.label) || shortName(app.name));
        var item = {
            kind: 'app',
            id: app.id,
            label: label,
            brand: brand,
            iconPath: app.iconPath || '',
            version: app.version || ''
        };
        // Optional [vertical, horizontal] inset % for native icons that look undersized.
        var pad = iconPadFor(app, entry || {});
        if (pad) item.iconPad = pad;
        return item;
    }

    function describe(app) {
        return {
            id: app.id, name: app.name, show: app.show, packageId: app.packageId,
            categories: app.categories ? Array.prototype.slice.call(app.categories) : [],
            iconPath: app.iconPath, version: app.version, consumer: isConsumer(app)
        };
    }

    window.Apps = {
        getInstalledApps: getInstalledApps,
        launchable: launchable,
        curated: curated,
        allSorted: allSorted,
        isConsumer: isConsumer,
        describe: describe,
        launch: launch,
        launchAppControl: launchAppControl,
        tvSettingsItem: tvSettingsItem,
        openTvSettings: openTvSettings,
        withTimeout: withTimeout
    };
})();
