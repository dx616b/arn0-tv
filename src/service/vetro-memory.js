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
        finish(null);
    }, REQUEST_TIMEOUT_MS);

    function finish(value) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        callback(value);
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
                finish(null);
                return;
            }
            response.setEncoding('utf8');
            var body = '';
            response.on('data', function (chunk) {
                if (finished) return;
                body += chunk;
                if (body.length > MAX_BODY_CHARS) {
                    requestHandle.abort();
                    finish(null);
                }
            });
            response.on('end', function () {
                finish(parseMonitor(body));
            });
            response.on('error', function () { finish(null); });
        });
        requestHandle.on('error', function () { finish(null); });
    } catch (e) {
        finish(null);
    }
}

module.exports = {
    parseMonitor: parseMonitor,
    request: request,
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS
};
