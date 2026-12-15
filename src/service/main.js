'use strict';

var http = require('http');
var url = require('url');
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
var PORT = 8123;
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
    if (req.method === 'POST' && parsed.pathname === '/vetro-app') {
        // Start, stop or restart an app through Vetro's "Arn0+" Shard (0.2.0 or newer).
        loadVetroModules();
        req.resume();
        var appPort = VetroMemory.normalizePort(parsed.query && parsed.query.port);
        if (appPort === null) {
            json(res, 400, { ok: false, reason: 'invalid-port' }, origin);
            return;
        }
        VetroScreenOff.appAction(appPort, String(parsed.query.action || ''), String(parsed.query.id || ''), function (reason, output) {
            json(res, 200, reason ? { ok: false, reason: reason } : { ok: true, output: output || '' }, origin);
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
    if (parsed.pathname === '/vetro-apps') {
        loadVetroModules();
        var appsPort = VetroMemory.normalizePort(parsed.query && parsed.query.port);
        if (appsPort === null) {
            json(res, 400, { ok: false, reason: 'invalid-port' }, origin);
            return;
        }
        VetroScreenOff.apps(appsPort, function (reason, ids, raw) {
            json(res, 200, reason ? { ok: false, reason: reason } : { ok: true, apps: ids, raw: raw || '' }, origin);
        });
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

server.on('error', function (error) {
    console.error('Arn0+ resource bridge could not listen:', error && error.message);
});
server.listen(PORT, '127.0.0.1');
