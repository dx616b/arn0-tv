'use strict';

var http = require('http');
var MAX_BODY_CHARS = 65536;
var REQUEST_TIMEOUT_MS = 2500;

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

function request(callback) {
    var finished = false;
    var requestHandle = null;
    var timer = setTimeout(function () {
        if (requestHandle) requestHandle.abort();
        finish(null, 'timeout');
    }, REQUEST_TIMEOUT_MS);

    function finish(value, reason) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        callback(value, reason || null);
    }

    try {
        requestHandle = http.get({
            host: '127.0.0.1',
            port: 8099,
            path: '/monitor?scope=summary',
            headers: { Accept: 'application/json' }
        }, function (response) {
            if (response.statusCode !== 200) {
                response.resume();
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
                    finish(null, 'response-too-large');
                }
            });
            response.on('end', function () {
                var value = parseMonitor(body);
                finish(value, value ? null : 'invalid-response');
            });
            response.on('error', function () { finish(null, 'response-error'); });
        });
        requestHandle.on('error', function () { finish(null, 'unreachable'); });
    } catch (e) {
        finish(null, 'request-error');
    }
}

module.exports = {
    parseMonitor: parseMonitor,
    request: request,
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS
};
