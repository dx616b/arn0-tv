'use strict';

var http = require('http');
var os = require('os');
var VetroMemory = require('./vetro-memory.js');

// The name of the Vetro Remapper rule the user creates: trigger "HTTP", action "Turn off screen".
// Nothing else is ever sent: no command, no key, only this one trigger name.
var TRIGGER = 'arn0-screen-off';
var REQUEST_TIMEOUT_MS = 5000;
var PROBE_TIMEOUT_MS = 800;
var DISCOVERY_TIMEOUT_MS = 6000;

function post(endpoint, callback) {
    var body = JSON.stringify({ type: 'http', value: TRIGGER });
    var done = false;
    var timer = null;
    var req = null;
    function finish(reason) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        callback(reason);
    }
    timer = setTimeout(function () {
        if (req) req.abort();
        finish('vetro-no-answer');
    }, REQUEST_TIMEOUT_MS);
    try {
        req = http.request({
            host: endpoint.host,
            port: endpoint.port,
            path: '/remap/run',
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
        }, function (response) {
            var text = '';
            response.setEncoding('utf8');
            response.on('data', function (chunk) {
                if (text.length < 4096) text += chunk;
            });
            response.on('end', function () {
                if (response.statusCode !== 200) {
                    finish('vetro-http-' + response.statusCode);
                    return;
                }
                var result;
                try { result = JSON.parse(text); } catch (e) { result = null; }
                if (!result || result.ok !== true) finish('vetro-refused');
                else if (!(result.sent > 0)) finish('no-rule');
                else finish(null);
            });
            response.on('error', function () { finish('vetro-response-error'); });
        });
        req.on('error', function () { finish('vetro-unreachable'); });
        req.end(body);
    } catch (e) {
        finish('vetro-request-error');
    }
}

// Finds Vetro by its agent status route, which answers at once and does not need the root agent
// to be healthy (the monitor route the RAM readings use waits for the agent). Only the ports Vetro
// is known to use are tried, and only a JSON answer shaped like Vetro's is accepted before the
// trigger is sent, so an unrelated local server never gets it.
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

// callback(reason) is null when the rule ran: 'no-rule' means Vetro answered but has no such rule.
function run(customPort, callback) {
    find(customPort, function (endpoint) {
        if (!endpoint) callback('vetro-not-found');
        else post(endpoint, callback);
    });
}

module.exports = { run: run, find: find, TRIGGER: TRIGGER, REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS };
