'use strict';

var http = require('http');
var VetroMemory = require('./vetro-memory.js');

// The name of the Vetro Remapper rule the user creates: trigger "HTTP", action "Turn off screen".
// Nothing else is ever sent: no command, no key, only this one trigger name.
var TRIGGER = 'arn0-screen-off';
var REQUEST_TIMEOUT_MS = 5000;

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

// Finds Vetro the same way the RAM bridge does, then runs the one rule. callback(reason) is
// null when the rule ran: 'no-rule' means Vetro answered but has no such rule.
function run(customPort, callback) {
    VetroMemory.request(function (value, reason, endpoint) {
        if (!value || !endpoint) {
            callback(reason || 'vetro-not-found');
            return;
        }
        post(endpoint, callback);
    }, customPort, false);
}

module.exports = { run: run, TRIGGER: TRIGGER, REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS };
