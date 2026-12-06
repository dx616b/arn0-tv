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

function endpointCandidates(interfaces) {
    var hosts = hostCandidates(interfaces);
    var ports = [9005, 8099, 9000];
    var endpoints = [];
    ports.forEach(function (port) {
        hosts.forEach(function (host) { endpoints.push({ host: host, port: port }); });
    });
    return endpoints;
}

function request(callback) {
    var finished = false;
    var endpoints;
    try { endpoints = endpointCandidates(os.networkInterfaces()); }
    catch (e) { endpoints = [{ host: '127.0.0.1', port: 9005 }, { host: '127.0.0.1', port: 8099 }, { host: '127.0.0.1', port: 9000 }]; }

    function finish(value, reason) {
        if (finished) return;
        finished = true;
        callback(value, reason || null);
    }

    function attempt(index, lastReason) {
        if (finished) return;
        if (index >= endpoints.length) {
            finish(null, lastReason || 'unreachable');
            return;
        }
        var endpoint = endpoints[index];
        var prefix = 'p' + endpoint.port + '-';
        var settled = false;
        var requestHandle = null;
        var timer = setTimeout(function () {
            if (requestHandle) requestHandle.abort();
            next(prefix + 'timeout');
        }, REQUEST_TIMEOUT_MS);

        function next(reason) {
            if (settled || finished) return;
            settled = true;
            clearTimeout(timer);
            attempt(index + 1, reason);
        }

        try {
            requestHandle = http.get({
                host: endpoint.host,
                port: endpoint.port,
                path: '/monitor?scope=summary',
                headers: { Accept: 'application/json' }
            }, function (response) {
                if (response.statusCode !== 200) {
                    response.resume();
                    next(prefix + 'http-' + response.statusCode);
                    return;
                }
                response.setEncoding('utf8');
                var body = '';
                response.on('data', function (chunk) {
                    if (finished || settled) return;
                    body += chunk;
                    if (body.length > MAX_BODY_CHARS) {
                        requestHandle.abort();
                        settled = true;
                        clearTimeout(timer);
                        finish(null, prefix + 'response-too-large');
                    }
                });
                response.on('end', function () {
                    var value = parseMonitor(body);
                    if (value) {
                        settled = true;
                        clearTimeout(timer);
                        finish(value, null);
                    } else {
                        next(prefix + 'invalid-response');
                    }
                });
                response.on('error', function () { next(prefix + 'response-error'); });
            });
            requestHandle.on('error', function () { next(prefix + 'unreachable'); });
        } catch (e) {
            next(prefix + 'request-error');
        }
    }

    attempt(0, null);
}

module.exports = {
    parseMonitor: parseMonitor,
    hostCandidates: hostCandidates,
    endpointCandidates: endpointCandidates,
    request: request,
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS
};
