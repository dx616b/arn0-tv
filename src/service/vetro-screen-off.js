'use strict';

var http = require('http');
var os = require('os');
var VetroMemory = require('./vetro-memory.js');

// Vetro's "Arn0+" Shard (shards/arn0) runs one fixed command, Samsung's
// Picture Off. Arn0+ only calls the Shard's off route; nothing else is sent to Vetro.
var SHARD_ID = 'arn0';
var OFF_PATH = '/plugins/' + SHARD_ID + '/api/off';
var WAKE_PATH = '/plugins/' + SHARD_ID + '/api/wake';
var STATUS_PATH = '/plugins/' + SHARD_ID + '/api/status';
var APPS_PATH = '/plugins/' + SHARD_ID + '/api/apps';
var APP_ID_RE = /^[A-Za-z0-9._-]{3,64}$/;
var APP_ACTIONS = { start: 1, stop: 1, restart: 1 };
var REQUEST_TIMEOUT_MS = 10000;
var APP_ACTION_TIMEOUT_MS = 24000;   // stop waits up to 4 s for the app to leave, restart adds 1 s
var PROBE_TIMEOUT_MS = 800;
var DISCOVERY_TIMEOUT_MS = 6000;

// What a Shard answer means. A Shard that is not installed is a 404; one that is installed but
// switched off in Vetro answers 503 "Plugin not running".
function reasonOf(statusCode, text) {
    var value = null;
    try { value = JSON.parse(text); } catch (e) { value = null; }
    var named = value && typeof value.reason === 'string' && /^[a-z-]{1,24}$/.test(value.reason) ? value.reason : null;
    if (statusCode === 200) return value && value.ok === true ? null : 'vetro-refused';
    if (statusCode === 404) return 'no-shard';
    if (named === 'agent-unavailable') return 'agent-unavailable';
    if (named === 'refused') return 'vetro-refused';
    if (statusCode === 503) return 'shard-off';
    return 'vetro-http-' + statusCode;
}

function call(endpoint, method, path, callback, timeoutMs) {
    var done = false;
    var req = null;
    var timer = setTimeout(function () {
        if (req) req.abort();
        finish('vetro-no-answer', null);
    }, timeoutMs || REQUEST_TIMEOUT_MS);
    function finish(reason, text) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        callback(reason, text);
    }
    try {
        req = http.request({
            host: endpoint.host,
            port: endpoint.port,
            path: path,
            method: method,
            headers: method === 'POST' ? { 'Content-Length': 0 } : { Accept: 'application/json' }
        }, function (response) {
            var text = '';
            response.setEncoding('utf8');
            response.on('data', function (chunk) { if (text.length < 4096) text += chunk; });
            response.on('end', function () {
                var reason = reasonOf(response.statusCode, text);
                finish(reason, text);
            });
            response.on('error', function () { finish('vetro-response-error', null); });
        });
        req.on('error', function () { finish('vetro-unreachable', null); });
        req.end();
    } catch (e) {
        finish('vetro-request-error', null);
    }
}

// Finds Vetro by its agent status route, which answers at once and does not need the root agent
// to be healthy (the monitor route the RAM readings use waits for the agent). Only the ports Vetro
// is known to use are tried, and only a JSON answer shaped like Vetro's is accepted before anything
// else is sent, so an unrelated local server never gets a request.
function looksLikeVetro(text) {
    var value;
    try { value = JSON.parse(text); } catch (e) { return null; }
    if (!value || typeof value.connected !== 'boolean' || typeof value.agent !== 'object') return null;
    return true;
}

function probe(endpoint, callback) {
    var done = false;
    var req = null;
    var timer = setTimeout(function () {
        if (req) req.abort();
        finish(null);
    }, PROBE_TIMEOUT_MS);
    function finish(found) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        callback(found);
    }
    try {
        req = http.get({ host: endpoint.host, port: endpoint.port, path: '/exec', headers: { Accept: 'application/json' } }, function (response) {
            var text = '';
            response.setEncoding('utf8');
            response.on('data', function (chunk) { if (text.length < 4096) text += chunk; });
            response.on('end', function () { finish(response.statusCode === 200 ? looksLikeVetro(text) : null); });
            response.on('error', function () { finish(null); });
        });
        req.on('error', function () { finish(null); });
    } catch (e) {
        finish(null);
    }
}

// callback(endpoint) with the endpoint ({host, port}) of the Vetro that answered, or null when none did.
function find(customPort, callback) {
    var endpoints;
    try { endpoints = VetroMemory.endpointCandidates(os.networkInterfaces(), customPort); }
    catch (e) { endpoints = VetroMemory.endpointCandidates({}, customPort); }
    var finished = false;
    var deadline = setTimeout(function () { end(null, null); }, DISCOVERY_TIMEOUT_MS);
    function end(endpoint) {
        if (finished) return;
        finished = true;
        clearTimeout(deadline);
        callback(endpoint);
    }
    function attempt(index) {
        if (finished) return;
        if (index >= endpoints.length) {
            end(null, null);
            return;
        }
        probe(endpoints[index], function (found) {
            if (finished) return;
            if (found) end(endpoints[index]);
            else attempt(index + 1);
        });
    }
    attempt(0);
}

// Safe availability check: reads Shard status without issuing a screen-off command.
function status(customPort, callback) {
    find(customPort, function (endpoint) {
        if (!endpoint) {
            callback({ ok: false, reason: 'vetro-not-found' });
            return;
        }
        call(endpoint, 'GET', STATUS_PATH, function (reason, text) {
            if (reason) {
                callback({ ok: false, reason: reason });
                return;
            }
            var value;
            try { value = JSON.parse(text || ''); } catch (e) { value = null; }
            if (!value || value.ok !== true) {
                callback({ ok: false, reason: 'vetro-refused' });
                return;
            }
            callback({ ok: true, state: value.state || 'unknown', version: value.version || null });
        });
    });
}

// callback(reason) is null when the Shard turned the screen off. Reasons: 'vetro-not-found',
// 'no-shard' (not installed), 'shard-off' (installed but switched off), 'agent-unavailable',
// 'vetro-refused', 'vetro-no-answer', ...
function run(customPort, callback) {
    find(customPort, function (endpoint) {
        if (!endpoint) callback('vetro-not-found');
        else call(endpoint, 'POST', OFF_PATH, function (reason) { callback(reason); });
    });
}

// Best-effort notification: the app calls this after it receives a key following screen-off.
function wake(customPort, callback) {
    find(customPort, function (endpoint) {
        if (!endpoint) callback('vetro-not-found');
        else call(endpoint, 'POST', WAKE_PATH, function (reason) { callback(reason); });
    });
}

// callback(reason, appIds). Needs Shard 0.2.0 or newer: an older Shard answers 404 here.
function apps(customPort, callback) {
    find(customPort, function (endpoint) {
        if (!endpoint) { callback('vetro-not-found', null); return; }
        call(endpoint, 'GET', APPS_PATH, function (reason, text) {
            if (reason === 'no-shard') { callback('shard-outdated', null); return; }
            if (reason) { callback(reason, null); return; }
            var value;
            try { value = JSON.parse(text || ''); } catch (e) { value = null; }
            if (!value || value.ok !== true || !Array.isArray(value.apps)) callback('vetro-refused', null);
            else callback(null, value.apps.filter(function (id) { return APP_ID_RE.test(id); }), String(value.raw || '').slice(0, 600));
        });
    });
}

// callback(reason) is null when the Shard ran the action. Reasons also include 'invalid-app',
// 'protected-app' and 'shard-outdated'.
function appAction(customPort, action, id, callback) {
    if (!APP_ACTIONS[action] || !APP_ID_RE.test(String(id))) { callback('invalid-app'); return; }
    find(customPort, function (endpoint) {
        if (!endpoint) { callback('vetro-not-found'); return; }
        var path = '/plugins/' + SHARD_ID + '/api/app/' + action + '?id=' + encodeURIComponent(id);
        call(endpoint, 'POST', path, function (reason, text) {
            if (reason === 'no-shard') { callback('shard-outdated'); return; }
            if (reason) {
                var body;
                try { body = JSON.parse(text || ''); } catch (e) { body = null; }
                callback(body && (body.reason === 'protected-app' || body.reason === 'invalid-app') ? body.reason : reason);
                return;
            }
            var done;
            try { done = JSON.parse(text || ''); } catch (e) { done = null; }
            callback(null, String(done && done.output || '').slice(0, 300));
        }, APP_ACTION_TIMEOUT_MS);
    });
}

module.exports = {
    apps: apps,
    appAction: appAction,
    APPS_PATH: APPS_PATH,
    run: run,
    wake: wake,
    status: status,
    SHARD_ID: SHARD_ID,
    OFF_PATH: OFF_PATH,
    WAKE_PATH: WAKE_PATH,
    STATUS_PATH: STATUS_PATH,
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS
};
