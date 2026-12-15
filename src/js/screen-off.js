/*
 * Really turn the screen off when the saver goes black (opt-in, needs Vetro and its Shard).
 *
 * A web app cannot switch the panel off: tizen.power does not exist and the Samsung
 * webapis.systemcontrol / remotepower calls throw NotSupportedError on a consumer TV. What does
 * work is Samsung's Picture Off (the deviced display state "lcdoff"; the sound keeps playing and any
 * remote button wakes the TV), which needs root. Vetro has a root agent, and the Vetro Shard
 * "Arn0+" (shards/arn0) runs exactly that one fixed command.
 *
 * This asks our own packaged service to call the Shard's fixed off route and, after a received
 * wake key, its state-only wake route. No command, key or root call is ever sent from here.
 */
(function () {
    'use strict';

    var ENDPOINT = 'http://127.0.0.1:8123';
    var TIMEOUT_MS = 18000;     // 6 s discovery plus the companion's 10 s Shard request deadline
    var SHARD = 'Arn0+';

    var MESSAGES = {
        'no-shard': 'the "' + SHARD + '" Shard is not installed in Vetro (install the file from the Arn0+ release)',
        'shard-off': 'the "' + SHARD + '" Shard is installed but switched off in Vetro',
        'agent-unavailable': 'Vetro\'s root agent is not available',
        'vetro-no-answer': 'Vetro did not answer within the request timeout (the root agent may be busy or stuck)',
        'vetro-refused': 'Vetro refused the request',
        'vetro-unreachable': 'could not reach Vetro',
        'vetro-not-found': 'Vetro was not found',
        'local-service-unreachable': 'the Arn0+ background service is not running',
        'local-service-timeout': 'the Arn0+ background service did not answer in time',
        'vetro-disabled': 'Vetro integration is turned off in Settings → System → Vetro integration'
    };

    var busy = false;
    var awaitingWake = false;

    function vetroEnabled() {
        var p = window.Prefs && Prefs.get().vetro;
        return !!p && p.enabled === true;
    }

    function enabled() {
        var prefs = window.Prefs && Prefs.get();
        return !!prefs && !!prefs.screensaver && prefs.screensaver.screenOff === true && vetroEnabled();
    }

    function configuredPort() {
        var vetro = window.Prefs && Prefs.get().vetro;
        var port = Number(vetro && vetro.port);
        return isFinite(port) && Math.floor(port) === port && port >= 1024 && port <= 65535 ? port : 0;
    }

    function describe(reason) {
        var code = String(reason || 'unavailable').replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'unavailable';
        if (MESSAGES[code]) return MESSAGES[code];
        return /^p\d+-/.test(code) || /^vetro-http-/.test(code) ? 'Vetro answered unexpectedly (' + code + ')' : code;
    }

    function send(path, callback) {
        var xhr;
        var settled = false;
        function finish(reason) {
            if (settled) return;
            settled = true;
            callback(reason || null);
        }
        try {
            xhr = new XMLHttpRequest();
            var port = configuredPort();
            xhr.open('POST', ENDPOINT + path + (port ? '?port=' + port : ''), true);
            xhr.timeout = TIMEOUT_MS;
            xhr.onload = function () {
                if (xhr.status < 200 || xhr.status >= 300) {
                    finish('local-http-' + xhr.status);
                    return;
                }
                try {
                    var result = JSON.parse(xhr.responseText || '');
                    finish(result && result.ok ? null : (result && result.reason) || 'invalid-response');
                } catch (e) {
                    finish('invalid-response');
                }
            };
            xhr.onerror = function () { finish('local-service-unreachable'); };
            xhr.ontimeout = function () { finish('local-service-timeout'); };
            xhr.send();
        } catch (e) {
            finish('local-request-error');
        }
    }

    // callback(reason) is optional; reason is null when the Shard turned the screen off.
    function request(callback) {
        if (busy) return;
        if (!vetroEnabled()) {
            if (callback) callback('vetro-disabled');
            return;
        }
        busy = true;
        var starting = window.SystemInfo && SystemInfo.startService ? SystemInfo.startService() : Promise.resolve(null);
        starting.then(function () {
            send('/screen-off', function (reason) {
                busy = false;
                if (!reason) awaitingWake = true;
                DevLog.log('Screen off via Vetro: ' + (reason ? describe(reason) : 'ok; press any remote button to turn the screen on'));
                if (callback) callback(reason);
            });
        });
    }

    // The TV may consume the key that physically wakes its panel, so this is best-effort: it runs
    // when Arn0+ receives the first key after a successful off request.
    function onWake() {
        if (!awaitingWake) return;
        awaitingWake = false;
        if (!vetroEnabled()) return;
        var starting = window.SystemInfo && SystemInfo.startService ? SystemInfo.startService() : Promise.resolve(null);
        starting.then(function () {
            send('/screen-wake', function (reason) {
                DevLog.log('Screen wake via Vetro: ' + (reason ? describe(reason) : 'Vetro marked the screen awake'));
            });
        }, function () {
            DevLog.log('Screen wake via Vetro: could not start the Arn0+ background service');
        });
    }

    // Called by the saver when its screen goes black.
    // callback(reason) is optional, as for request(): reason is null when the screen is off.
    function onDark(callback) {
        if (enabled()) request(callback);
    }

    if (window.document && document.addEventListener) {
        document.addEventListener('keydown', onWake, true);
    }

    window.ScreenOff = {
        enabled: enabled,
        request: request,
        onDark: onDark,
        onWake: onWake,
        describe: describe
    };
})();
