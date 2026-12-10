/*
 * Really turn the screen off when the saver goes black (opt-in, needs Vetro and its Shard).
 *
 * A web app cannot switch the panel off: tizen.power does not exist and the Samsung
 * webapis.systemcontrol / remotepower calls throw NotSupportedError on a consumer TV. What does
 * work is Samsung's Picture Off (the deviced display state "lcdoff"; the sound keeps playing and any
 * remote button wakes the TV), which needs root. Vetro has a root agent, and the Vetro Shard
 * "Arn0+" (shards/arn0) runs exactly that one fixed command.
 *
 * This asks our own packaged service, which finds Vetro and calls only the Shard's two routes. No
 * command, key or root call is ever sent from here. Every answer is written to the Lab log.
 */
(function () {
    'use strict';

    var ENDPOINT = 'http://127.0.0.1:8123/screen-off';
    var STATUS_ENDPOINT = 'http://127.0.0.1:8123/vetro-status';
    var TIMEOUT_MS = 14000;     // the service looks for Vetro for up to 6 s, then waits up to 5 s
    var SHARD = 'Arn0+';

    var MESSAGES = {
        'no-shard': 'the "' + SHARD + '" Shard is not installed in Vetro (install the file from the Arn0+ release)',
        'shard-off': 'the "' + SHARD + '" Shard is installed but switched off in Vetro',
        'agent-unavailable': 'Vetro\'s root agent is not available',
        'vetro-no-answer': 'Vetro did not answer in time (its root agent may be stuck)',
        'vetro-refused': 'Vetro refused the request',
        'vetro-unreachable': 'could not reach Vetro',
        'vetro-not-found': 'Vetro was not found',
        'local-service-unreachable': 'the Arn0+ background service is not running',
        'local-service-timeout': 'the Arn0+ background service did not answer in time'
    };

    var busy = false;

    function enabled() {
        var p = window.Prefs && Prefs.get().screensaver;
        return !!p && p.screenOff === true;
    }

    function configuredPort() {
        var a = window.Prefs && Prefs.get().appearance;
        var port = Number(a && a.vetroPort);
        return isFinite(port) && Math.floor(port) === port && port >= 1024 && port <= 65535 ? port : 0;
    }

    function shardText(shard) {
        return shard === 'ready' ? 'ready' : shard === 'missing' ? 'not installed' : shard === 'off' ? 'installed but switched off' : 'not checked';
    }

    function describe(reason) {
        var code = String(reason || 'unavailable').replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'unavailable';
        if (MESSAGES[code]) return MESSAGES[code];
        return /^p\d+-/.test(code) || /^vetro-http-/.test(code) ? 'Vetro answered unexpectedly (' + code + ')' : code;
    }

    function send(callback) {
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
            xhr.open('POST', ENDPOINT + (port ? '?port=' + port : ''), true);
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

    // Is Vetro there? callback(result): {ok: true, port, agentConnected} or {ok: false, reason}.
    function check(callback) {
        var starting = window.SystemInfo && SystemInfo.startService ? SystemInfo.startService() : Promise.resolve(null);
        starting.then(function () {
            var xhr;
            var settled = false;
            function finish(result) {
                if (settled) return;
                settled = true;
                DevLog.log('Vetro connection: ' + (result.ok
                    ? 'found on port ' + result.port + ', root agent ' + (result.agentConnected ? 'connected' : 'not connected') +
                        ', screen-off Shard ' + shardText(result.shard)
                    : describe(result.reason)));
                callback(result);
            }
            try {
                xhr = new XMLHttpRequest();
                var port = configuredPort();
                xhr.open('GET', STATUS_ENDPOINT + (port ? '?port=' + port : ''), true);
                xhr.timeout = TIMEOUT_MS;
                xhr.onload = function () {
                    try {
                        var result = JSON.parse(xhr.responseText || '');
                        finish(xhr.status === 200 && result && result.ok
                            ? { ok: true, port: result.port, agentConnected: result.agentConnected === true, shard: result.shard }
                            : { ok: false, reason: (result && result.reason) || 'local-http-' + xhr.status });
                    } catch (e) {
                        finish({ ok: false, reason: 'invalid-response' });
                    }
                };
                xhr.onerror = function () { finish({ ok: false, reason: 'local-service-unreachable' }); };
                xhr.ontimeout = function () { finish({ ok: false, reason: 'local-service-timeout' }); };
                xhr.send();
            } catch (e) {
                finish({ ok: false, reason: 'local-request-error' });
            }
        });
    }

    // callback(reason) is optional; reason is null when the Shard turned the screen off.
    function request(callback) {
        if (busy) return;
        busy = true;
        var starting = window.SystemInfo && SystemInfo.startService ? SystemInfo.startService() : Promise.resolve(null);
        starting.then(function () {
            send(function (reason) {
                busy = false;
                DevLog.log('Screen off via Vetro: ' + (reason ? describe(reason) : 'ok; press any remote button to turn the screen on'));
                if (callback) callback(reason);
            });
        });
    }

    // Called by the saver when its screen goes black.
    // callback(reason) is optional, as for request(): reason is null when the screen is off.
    function onDark(callback) {
        if (enabled()) request(callback);
    }

    window.ScreenOff = {
        enabled: enabled,
        request: request,
        check: check,
        onDark: onDark,
        describe: describe,
        shardText: shardText,
        SHARD: SHARD,
        // Lab: try it without waiting for the saver to go black. The screen goes off at once; any key wakes it.
        actions: function () {
            return [{ label: 'Screen off via Vetro: test now (the screen goes off, any key wakes it)', run: function () { request(); } }];
        }
    };
})();
