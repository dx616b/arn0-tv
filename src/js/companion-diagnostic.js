/* Diagnostic build only: bounded, user-triggered companion startup checks. */
(function () {
    'use strict';
    var BUILD = 'issue96-port18123-1';
    var running = false;

    function log(text) { DevLog.log('  ' + text); }
    function errorText(error) {
        return String(error && error.name || 'Error') + ': ' + String(error && error.message || error || 'unknown');
    }
    function apiCall(label, invoke) {
        return new Promise(function (resolve) {
            var done = false;
            var timer = setTimeout(function () { finish(null, 'timeout'); }, 3000);
            function finish(value, error) {
                if (done) return;
                done = true;
                clearTimeout(timer);
                if (error) log(label + ' -> ' + error);
                resolve(value);
            }
            try {
                invoke(function (value) { finish(value); }, function (error) { finish(null, errorText(error)); });
            } catch (error) { finish(null, errorText(error)); }
        });
    }
    function probe(port, route) {
        return new Promise(function (resolve) {
            var xhr;
            var done = false;
            var started = Date.now();
            var timer = setTimeout(function () { finish('deadline exceeded'); if (xhr) xhr.abort(); }, 3500);
            function finish(result) {
                if (done) return;
                done = true;
                clearTimeout(timer);
                log(port + route + ' -> ' + result + ' (' + (Date.now() - started) + ' ms)');
                resolve();
            }
            try {
                xhr = new XMLHttpRequest();
                xhr.open('GET', 'http://127.0.0.1:' + port + route, true);
                xhr.timeout = 3000;
                xhr.onload = function () {
                    var details = '';
                    if (route === '/health' && xhr.status === 200) {
                        try {
                            var body = JSON.parse(xhr.responseText);
                            details = ' ' + JSON.stringify({ service: body.service, build: body.build,
                                port: body.port, uptimeSeconds: body.uptimeSeconds });
                        } catch (error) { details = ' (invalid health JSON)'; }
                    }
                    finish('HTTP ' + xhr.status + details);
                };
                xhr.onerror = function () { finish('network failure (refused, blocked, or unavailable; see console)'); };
                xhr.ontimeout = function () { finish('request timeout'); };
                xhr.send();
            } catch (error) { finish(errorText(error)); }
        });
    }
    function ports(phase) {
        log('port checks: ' + phase);
        return Promise.all([probe(8123, '/health'), probe(8123, '/cpu'),
            probe(18123, '/health'), probe(18123, '/cpu')]);
    }
    function run() {
        if (running) return Promise.resolve();
        running = true;
        DevLog.log('--- Companion startup diagnostic start: ' + BUILD + ' ---');
        var app;
        var packageId;
        var serviceId;
        try {
            app = window.tizen && tizen.application;
            var info = app.getCurrentApplication().appInfo;
            packageId = info.packageId || String(info.id || '').split('.')[0];
            if (!/^[a-z0-9]{10}$/i.test(packageId)) throw new Error('Invalid package ID: ' + packageId);
            serviceId = packageId + '.svc';
            log('app=' + info.id + ', package=' + packageId + ', version=' + info.version);
            log('expected service=' + serviceId + ', configured port=18123');
        } catch (error) {
            log('identity unavailable -> ' + errorText(error));
        }
        function contexts(phase) {
            return apiCall('running services ' + phase, function (ok, fail) { app.getAppsContext(ok, fail); }).then(function (items) {
                if (!items) return;
                var matching = items.filter(function (item) { return String(item.appId || '').indexOf(packageId + '.') === 0; });
                log('running ' + phase + ' -> ' + JSON.stringify(matching.map(function (item) {
                    return { appId: item.appId, contextId: item.id };
                })));
            });
        }
        var work = Promise.resolve();
        if (serviceId) {
            work = apiCall('installed apps', function (ok, fail) { app.getAppsInfo(ok, fail); }).then(function (items) {
                if (!items) return;
                log('matching installed apps -> ' + JSON.stringify(items.filter(function (item) {
                    return item.packageId === packageId || /arn0|arn0\+ companion/i.test(item.name || '');
                }).map(function (item) { return { id: item.id, packageId: item.packageId, name: item.name, version: item.version }; })));
            }).then(function () { return contexts('before launch'); });
        }
        return work.then(function () { return ports('before launch'); }).then(function () {
            if (!serviceId) return;
            return apiCall('launch ' + serviceId, function (ok, fail) {
                app.launch(serviceId, function () { log('launch ' + serviceId + ' -> success'); ok(true); }, fail);
            }).then(function () { return new Promise(function (resolve) { setTimeout(resolve, 1000); }); })
                .then(function () { return contexts('after launch'); });
        }).then(function () { return ports('after launch'); }).then(finish, function (error) {
            log('diagnostic failed -> ' + errorText(error));
            finish();
        });
        function finish() {
            running = false;
            DevLog.log('--- Companion startup diagnostic end ---');
        }
    }
    window.CompanionDiagnostic = { run: run };
})();
