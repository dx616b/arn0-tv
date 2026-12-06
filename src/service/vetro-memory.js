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
    var parsed = {
        totalBytes: memory.totalBytes,
        availableBytes: memory.availableBytes,
        swapTotalBytes: null,
        swapFreeBytes: null,
        zram: null
    };
    if (typeof memory.swapTotalBytes === 'number' && isFinite(memory.swapTotalBytes) && memory.swapTotalBytes >= 0
        && typeof memory.swapFreeBytes === 'number' && isFinite(memory.swapFreeBytes)
        && memory.swapFreeBytes >= 0 && memory.swapFreeBytes <= memory.swapTotalBytes) {
        parsed.swapTotalBytes = memory.swapTotalBytes;
        parsed.swapFreeBytes = memory.swapFreeBytes;
    }
    var zram = result.zram;
    if (zram && typeof zram.logicalBytes === 'number' && isFinite(zram.logicalBytes) && zram.logicalBytes >= 0
        && typeof zram.compressedBytes === 'number' && isFinite(zram.compressedBytes) && zram.compressedBytes >= 0
        && typeof zram.physicalBytes === 'number' && isFinite(zram.physicalBytes) && zram.physicalBytes >= 0) {
        parsed.zram = {
            logicalBytes: zram.logicalBytes,
            compressedBytes: zram.compressedBytes,
            physicalBytes: zram.physicalBytes
        };
    }
    return parsed;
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

function normalizePort(value) {
    if (value === undefined || value === null || value === '' || value === 0 || value === '0') return 0;
    if (!/^\d+$/.test(String(value))) return null;
    var port = Number(value);
    return isFinite(port) && Math.floor(port) === port && port >= 1024 && port <= 65535 ? port : null;
}

function endpointCandidates(interfaces, customPort) {
    var hosts = hostCandidates(interfaces);
    var ports = [];
    var custom = normalizePort(customPort);
    if (custom) ports.push(custom);
    [9005, 8099, 9000].forEach(function (port) {
        if (ports.indexOf(port) < 0) ports.push(port);
    });
    var endpoints = [];
    ports.forEach(function (port) {
        hosts.forEach(function (host) { endpoints.push({ host: host, port: port }); });
    });
    return endpoints;
}

function request(callback, customPort) {
    var finished = false;
    var endpoints;
    try { endpoints = endpointCandidates(os.networkInterfaces(), customPort); }
    catch (e) { endpoints = endpointCandidates({}, customPort); }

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
    normalizePort: normalizePort,
    hostCandidates: hostCandidates,
    endpointCandidates: endpointCandidates,
    request: request,
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS
};
