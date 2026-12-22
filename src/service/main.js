'use strict';

var http = require('http');
var url = require('url');
var path = require('path');
var VetroMemory = null;
var VetroScreenOff = null;
var sampleCpu = require('./cpu-total.js').createSampler();
var systemStats = require('./system-stats.js').createReader();

// Keep Home's local CPU companion independent of Vetro. Load the optional Vetro modules only when
// a Vetro-backed route is actually requested, so a CPU request never needs Vetro code or connectivity.
function loadVetroModules() {
    if (!VetroMemory) VetroMemory = require('./vetro-memory.js');
    if (!VetroScreenOff) VetroScreenOff = require('./vetro-screen-off.js');
}
var PORT_MIN = 8123;
var PORT_MAX = 8191;
var APP_ROLE = 'arn0plus';
var APP_PACKAGE_ID = '';
try {
    var appRoot = typeof __dirname === 'string' ? path.resolve(__dirname, '..') : '';
    var pkgMatch = /[\\/]apps[\\/]([^\\/]+)[\\/]/.exec(String(__dirname || '') + '/');
    if (pkgMatch) APP_PACKAGE_ID = pkgMatch[1];
    if (!APP_PACKAGE_ID && appRoot) APP_PACKAGE_ID = path.basename(appRoot);
    if (!APP_PACKAGE_ID && typeof process !== 'undefined' && process.env && process.env.AUL_ROOT_PATH) {
        APP_PACKAGE_ID = path.basename(process.env.AUL_ROOT_PATH);
    }
    if (!APP_PACKAGE_ID && typeof process !== 'undefined' && process.env && process.env.AUL_APPID) {
        APP_PACKAGE_ID = String(process.env.AUL_APPID).replace(/\.(svc|Launcher)$/, '');
    }
} catch (ignore) { /* tests and non-Tizen shells may not expose app identity */ }
var CACHE_MS = 5000;
var cache = {};
var pending = {};

function memory(port, force, callback) {
    loadVetroModules();
    var key = port ? String(port) : 'auto';
    var cached = cache[key];
    if (!force && cached && Date.now() - cached.at < CACHE_MS) {
        callback(cached);
        return;
    }
    if (pending[key]) {
        pending[key].push(callback);
        return;
    }
    pending[key] = [callback];
    VetroMemory.request(function (value, reason) {
        var result = { at: Date.now(), value: value, reason: reason || null };
        cache[key] = result;
        var callbacks = pending[key] || [];
        delete pending[key];
        callbacks.forEach(function (done) { done(result); });
    }, port, force);
}

function json(res, status, value, origin) {
    var headers = {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    };
    if (origin) {
        headers['Access-Control-Allow-Origin'] = origin;
        headers.Vary = 'Origin';
    }
    res.writeHead(status, headers);
    res.end(JSON.stringify(value));
}

function isLoopbackHost(value) {
    var host = String(value || '').toLowerCase().replace(/:\d+$/, '');
    return host === '127.0.0.1' || host === 'localhost';
}

function allowedOrigin(origin) {
    // Packaged Tizen widgets normally send "null". Reject ordinary websites even if a browser
    // is pointed at the local port; the listener is loopback-only and serves local resource figures.
    return !origin || origin === 'null' || !/^https?:\/\//i.test(origin);
}

function probeExisting(port, done) {
    var finished = false;
    function finish(value) { if (!finished) { finished = true; done(value); } }
    try {
        var req = http.get({ host: '127.0.0.1', port: port, path: '/companion-info', timeout: 500,
            headers: { Host: '127.0.0.1:' + port } }, function (res) {
            var body = '';
            res.on('data', function (c) { body += c; });
            res.on('end', function () {
                try {
                    var info = JSON.parse(body);
                    finish(!!(APP_PACKAGE_ID && APP_PACKAGE_ID !== 'wgt' && info &&
                        info.role === APP_ROLE && info.packageId === APP_PACKAGE_ID));
                } catch (e) { finish(false); }
            });
        });
        req.on('timeout', function () { req.abort(); finish(false); });
        req.on('error', function () { finish(false); });
    } catch (e) { finish(false); }
}

function listenInRange(server, port) {
    function tryPort(candidate) {
        function failed(error) {
            server.removeListener('listening', ready);
            if (error && error.code === 'EADDRINUSE' && candidate < PORT_MAX) {
                // A companion from this same package is already serving: do not stack a second one.
                probeExisting(candidate, function (same) {
                    if (same) {
                        console.log('Local companion already running on ' + candidate + '; exiting');
                        process.exit(0);
                    }
                    tryPort(candidate + 1);
                });
                return;
            }
            console.error('Local companion could not bind:', error && error.message);
        }
        function ready() {
            server.removeListener('error', failed);
            console.log('Local companion listening on 127.0.0.1:' + server.address().port);
        }
        server.once('error', failed);
        server.once('listening', ready);
        server.listen(candidate, '127.0.0.1');
    }
    tryPort(port);
}

var server = http.createServer(function (req, res) {
    var origin = req.headers && req.headers.origin;
    if (!isLoopbackHost(req.headers && req.headers.host) || !allowedOrigin(origin)) {
        json(res, 403, { ok: false }, null);
        return;
    }
    if (req.method === 'OPTIONS') {
        var headers = {
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Cache-Control': 'no-store'
        };
        if (origin) {
            headers['Access-Control-Allow-Origin'] = origin;
            headers.Vary = 'Origin';
        }
        res.writeHead(204, headers);
        res.end();
        return;
    }
    var parsed = url.parse(String(req.url || ''), true);
    if (req.method === 'GET' && parsed.pathname === '/companion-info') {
        json(res, 200, { ok: true, role: APP_ROLE, kind: 'main',
            packageId: APP_PACKAGE_ID, port: server.address() && server.address().port }, origin);
        return;
    }
    if (req.method === 'POST' && parsed.pathname === '/screen-off') {
        // Asks Vetro's "Arn0+" Shard to turn the screen off; see vetro-screen-off.js.
        loadVetroModules();
        req.resume();
        var offPort = VetroMemory.normalizePort(parsed.query && parsed.query.port);
        if (offPort === null) {
            json(res, 400, { ok: false, reason: 'invalid-port' }, origin);
            return;
        }
        VetroScreenOff.run(offPort, function (reason) {
            json(res, 200, reason ? { ok: false, reason: reason } : { ok: true }, origin);
        });
        return;
    }
    if (req.method === 'POST' && parsed.pathname === '/screen-wake') {
        // Best-effort notification after Arn0+ receives a key following Picture Off.
        loadVetroModules();
        req.resume();
        var wakePort = VetroMemory.normalizePort(parsed.query && parsed.query.port);
        if (wakePort === null) {
            json(res, 400, { ok: false, reason: 'invalid-port' }, origin);
            return;
        }
        VetroScreenOff.wake(wakePort, function (reason) {
            json(res, 200, reason ? { ok: false, reason: reason } : { ok: true }, origin);
        });
        return;
    }
    if (req.method !== 'GET') {
        json(res, 405, { ok: false }, origin);
        return;
    }
    if (parsed.pathname === '/cpu') {
        var cpu = sampleCpu();
        systemStats.read(function (stats) {
            cpu.memory = stats.memory;
            cpu.storage = stats.storage;
            cpu.temperature = stats.temperature;
            json(res, 200, cpu, origin);
        });
        return;
    }
    if (parsed.pathname === '/system') {
        var systemCpu = sampleCpu();
        systemStats.details(function (stats) {
            json(res, 200, { ok: true, cpu: systemCpu, stats: stats }, origin);
        });
        return;
    }
    if (parsed.pathname === '/process-probe') {
        json(res, 200, systemStats.processProbe(), origin);
        return;
    }
    if (parsed.pathname === '/vetro-status') {
        loadVetroModules();
        var statusPort = VetroMemory.normalizePort(parsed.query && parsed.query.port);
        if (statusPort === null) {
            json(res, 400, { ok: false, reason: 'invalid-port' }, origin);
            return;
        }
        VetroScreenOff.status(statusPort, function (result) { json(res, 200, result, origin); });
        return;
    }
    if (parsed.pathname === '/vetro-processes') {
        loadVetroModules();
        var processPort = VetroMemory.normalizePort(parsed.query && parsed.query.port);
        if (processPort === null) {
            json(res, 400, { ok: false, reason: 'invalid-port' }, origin);
            return;
        }
        VetroMemory.requestProcesses(function (value, reason) {
            json(res, 200, value ? { ok: true, value: value } : {
                ok: false, reason: reason || 'vetro-processes-unavailable'
            }, origin);
        }, processPort);
        return;
    }
    if (parsed.pathname !== '/resources') {
        json(res, 404, { ok: false }, origin);
        return;
    }
    var port = VetroMemory.normalizePort(parsed.query && parsed.query.port);
    if (port === null) {
        json(res, 400, { ok: false, reason: 'invalid-port' }, origin);
        return;
    }
    var force = parsed.query && parsed.query.force === '1';
    memory(port, force, function (result) {
        json(res, 200, result.value
            ? { ok: true, resources: result.value }
            : { ok: false, reason: result.reason || 'unavailable' }, origin);
    });
});

listenInRange(server, PORT_MIN);
