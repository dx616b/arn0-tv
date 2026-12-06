'use strict';

var http = require('http');
var os = require('os');
var MAX_BODY_CHARS = 65536;
var REQUEST_TIMEOUT_MS = 800;

function parseMonitor(body) {
    var result;
    try {
        result = JSON.parse(String(body || ''));
    } catch (e) {
        return null;
    }
    var memory = result && result.memory;
    if (!memory || typeof memory.totalBytes !== 'number' || !isFinite(memory.totalBytes) || memory.totalBytes <= 0
        || typeof memory.availableBytes !== 'number' || !isFinite(memory.availableBytes)
        || memory.availableBytes < 0 || memory.availableBytes > memory.totalBytes) return null;
    return {
        totalBytes: memory.totalBytes,
        availableBytes: memory.availableBytes
    };
}

function hostCandidates(interfaces) {
    var hosts = ['127.0.0.1'];
    var seen = { '127.0.0.1': true };
    Object.keys(interfaces || {}).forEach(function (name) {
        (interfaces[name] || []).forEach(function (item) {
            var family = item && item.family;
            var address = item && item.address;
            if ((family === 'IPv4' || family === 4) && address && !item.internal && !seen[address]) {
                seen[address] = true;
                hosts.push(address);
            }
        });
    });
    return hosts;
}

function request(callback) {
    var finished = false;
    var hosts;
    try { hosts = hostCandidates(os.networkInterfaces()); }
    catch (e) { hosts = ['127.0.0.1']; }

    function finish(value, reason) {
        if (finished) return;
        finished = true;
        callback(value, reason || null);
    }

    function attempt(index, lastReason) {
        if (finished) return;
        if (index >= hosts.length) {
            finish(null, lastReason || 'unreachable');
            return;
        }
        var settled = false;
        var requestHandle = null;
        var timer = setTimeout(function () {
            if (requestHandle) requestHandle.abort();
            next('timeout');
        }, REQUEST_TIMEOUT_MS);

        function next(reason) {
            if (settled || finished) return;
            settled = true;
            clearTimeout(timer);
            attempt(index + 1, reason);
        }

        try {
            requestHandle = http.get({
                host: hosts[index],
                port: 8099,
                path: '/monitor?scope=summary',
                headers: { Accept: 'application/json' }
            }, function (response) {
                if (response.statusCode !== 200) {
                    response.resume();
                    settled = true;
                    clearTimeout(timer);
                    finish(null, 'http-' + response.statusCode);
                    return;
                }
                response.setEncoding('utf8');
                var body = '';
                response.on('data', function (chunk) {
                    if (finished) return;
                    body += chunk;
                    if (body.length > MAX_BODY_CHARS) {
                        requestHandle.abort();
                        settled = true;
                        clearTimeout(timer);
                        finish(null, 'response-too-large');
                    }
                });
                response.on('end', function () {
                    var value = parseMonitor(body);
                    settled = true;
                    clearTimeout(timer);
                    finish(value, value ? null : 'invalid-response');
                });
                response.on('error', function () { next('response-error'); });
            });
            requestHandle.on('error', function () { next('unreachable'); });
        } catch (e) {
            next('request-error');
        }
    }

    attempt(0, null);
}

module.exports = {
    parseMonitor: parseMonitor,
    hostCandidates: hostCandidates,
    request: request,
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS
};
