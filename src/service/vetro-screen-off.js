'use strict';

var http = require('http');
var os = require('os');
var VetroMemory = require('./vetro-memory.js');

// Vetro's "Arn0+ screen off" Shard (shards/arn0-screen-off) runs one fixed command, Samsung's
// Picture Off. Arn0+ only ever calls its two routes: nothing else is sent to Vetro.
var SHARD_ID = 'arn0-screen-off';
var OFF_PATH = '/plugins/' + SHARD_ID + '/api/off';
var STATUS_PATH = '/plugins/' + SHARD_ID + '/api/status';
var REQUEST_TIMEOUT_MS = 6000;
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

function call(endpoint, method, path, callback) {
    var done = false;
    var req = null;
    var timer = setTimeout(function () {
        if (req) req.abort();
        finish('vetro-no-answer', null);
    }, REQUEST_TIMEOUT_MS);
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
    return { agentConnected: value.connected === true };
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

// callback(endpoint, agent) with the endpoint ({host, port}) of the Vetro that answered and the
// agent status it reported, or callback(null, null) when none did.
function find(customPort, callback) {
    var endpoints;
    try { endpoints = VetroMemory.endpointCandidates(os.networkInterfaces(), customPort); }
    catch (e) { endpoints = VetroMemory.endpointCandidates({}, customPort); }
    var finished = false;
    var deadline = setTimeout(function () { end(null, null); }, DISCOVERY_TIMEOUT_MS);
    function end(endpoint, agent) {
        if (finished) return;
        finished = true;
        clearTimeout(deadline);
        callback(endpoint, agent);
    }
    function attempt(index) {
        if (finished) return;
        if (index >= endpoints.length) {
            end(null, null);
            return;
        }
        probe(endpoints[index], function (found) {
            if (finished) return;
            if (found) end(endpoints[index], found);
            else attempt(index + 1);
        });
    }
    attempt(0);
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

// callback(info): { found: false } or { found: true, port, agentConnected, shard } where shard is
// 'ready', 'missing' (not installed) or 'off' (installed, switched off in Vetro).
function status(customPort, callback) {
    find(customPort, function (endpoint, agent) {
        if (!endpoint) { callback({ found: false }); return; }
        call(endpoint, 'GET', STATUS_PATH, function (reason) {
            callback({
                found: true,
                port: endpoint.port,
                agentConnected: !!(agent && agent.agentConnected),
                shard: !reason ? 'ready' : reason === 'no-shard' ? 'missing' : reason === 'shard-off' ? 'off' : 'unknown'
            });
        });
    });
}

module.exports = {
    run: run,
    find: find,
    status: status,
    SHARD_ID: SHARD_ID,
    OFF_PATH: OFF_PATH,
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS
};
