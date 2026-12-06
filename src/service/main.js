'use strict';

var http = require('http');
var VetroMemory = require('./vetro-memory.js');
var PORT = 8123;
var CACHE_MS = 5000;
var cache = { at: 0, value: null, reason: null };
var pending = false;
var waiters = [];

function deliver(value, reason) {
    cache = { at: Date.now(), value: value, reason: reason || null };
    pending = false;
    var callbacks = waiters;
    waiters = [];
    callbacks.forEach(function (callback) { callback(cache); });
}

function memory(callback) {
    if (cache.at && Date.now() - cache.at < CACHE_MS) {
        callback(cache);
        return;
    }
    waiters.push(callback);
    if (pending) return;
    pending = true;
    VetroMemory.request(deliver);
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
    // is pointed at the local port; the listener is loopback-only and serves just RAM figures.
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
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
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
    if (req.method !== 'GET') {
        json(res, 405, { ok: false }, origin);
        return;
    }
    if (String(req.url || '').split('?')[0] !== '/memory') {
        json(res, 404, { ok: false }, origin);
        return;
    }
    memory(function (result) {
        json(res, 200, result.value
            ? { ok: true, memory: result.value }
            : { ok: false, reason: result.reason || 'unavailable' }, origin);
    });
});

server.on('error', function (error) {
    console.error('Arn0+ resource bridge could not listen:', error && error.message);
});
server.listen(PORT, '127.0.0.1');
