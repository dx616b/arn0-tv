'use strict';

var http = require('http');
var os = require('os');
var MAX_BODY_CHARS = 65536;
var MAX_PROCESS_BODY_CHARS = 524288;
var REQUEST_TIMEOUT_MS = 800;
var PROCESS_REQUEST_TIMEOUT_MS = 8000;
var DISCOVERY_TIMEOUT_MS = 6000;

function numberIn(value, min, max) {
    return typeof value === 'number' && isFinite(value) && value >= min && value <= max;
}

function parseMonitor(body) {
    var result;
    try {
        result = JSON.parse(String(body || ''));
    } catch (e) {
        return null;
    }
    var memory = result && result.memory;
    if (!memory || !numberIn(memory.totalBytes, 1, Number.MAX_VALUE)
        || !numberIn(memory.availableBytes, 0, memory.totalBytes)) return null;
    var parsed = {
        memory: { totalBytes: memory.totalBytes, availableBytes: memory.availableBytes, swap: null },
        zram: null,
        cpuPercent: null,
        cores: [],
        coreCount: null,
        frequencyMHz: null,
        temperatureC: null,
        loadAverage: null,
        storage: null,
        network: [],
        uptimeSeconds: null
    };
    if (numberIn(memory.swapTotalBytes, 0, Number.MAX_VALUE)
        && numberIn(memory.swapFreeBytes, 0, memory.swapTotalBytes)) {
        parsed.memory.swap = {
            totalBytes: memory.swapTotalBytes,
            freeBytes: memory.swapFreeBytes
        };
    }
    var zram = result.zram;
    if (zram && numberIn(zram.logicalBytes, 0, Number.MAX_VALUE)
        && numberIn(zram.compressedBytes, 0, Number.MAX_VALUE)
        && numberIn(zram.physicalBytes, 0, Number.MAX_VALUE)) {
        parsed.zram = {
            logicalBytes: zram.logicalBytes,
            compressedBytes: zram.compressedBytes,
            physicalBytes: zram.physicalBytes
        };
    }
    var cpu = result.cpu;
    if (cpu) {
        if (numberIn(cpu.percent, 0, 100)) parsed.cpuPercent = cpu.percent;
        if (Array.isArray(cpu.cores)) {
            parsed.cores = cpu.cores.slice(0, 8).map(function (core, index) {
                return {
                    name: core && /^[A-Za-z0-9_-]{1,12}$/.test(String(core.name || '')) ? String(core.name) : 'CPU' + index,
                    percent: core && numberIn(core.percent, 0, 100) ? core.percent : null
                };
            });
        }
    }
    var telemetry = result.telemetry || {};
    if (numberIn(telemetry.cpu_cores, 1, 128)) parsed.coreCount = Math.floor(telemetry.cpu_cores);
    else if (parsed.cores.length) parsed.coreCount = parsed.cores.length;
    if (numberIn(telemetry.cpu_freq_khz, 1, Number.MAX_VALUE)) parsed.frequencyMHz = telemetry.cpu_freq_khz / 1000;
    if (numberIn(telemetry.soctemp_c, -20, 200)) parsed.temperatureC = telemetry.soctemp_c;
    var load = String(telemetry.loadavg || '').trim().split(/\s+/).slice(0, 3).map(Number);
    if (load.length === 3 && load.every(function (value) { return numberIn(value, 0, Number.MAX_VALUE); })) {
        parsed.loadAverage = load;
    }
    var uptime = numberIn(result.uptimeSeconds, 0, Number.MAX_VALUE) ? result.uptimeSeconds : telemetry.uptime_s;
    if (numberIn(uptime, 0, Number.MAX_VALUE)) parsed.uptimeSeconds = uptime;
    var storage = result.storage;
    if (storage && numberIn(storage.totalBytes, 1, Number.MAX_VALUE)
        && numberIn(storage.availableBytes, 0, storage.totalBytes)) {
        parsed.storage = {
            totalBytes: storage.totalBytes,
            usedBytes: numberIn(storage.usedBytes, 0, storage.totalBytes)
                ? storage.usedBytes : storage.totalBytes - storage.availableBytes,
            availableBytes: storage.availableBytes,
            usedPercent: numberIn(storage.usedPercent, 0, 100) ? storage.usedPercent : null,
            mount: typeof storage.mount === 'string' ? storage.mount.slice(0, 32) : null
        };
    }
    if (Array.isArray(result.network)) {
        parsed.network = result.network.slice(0, 8).filter(function (network) {
            return network && typeof network.name === 'string' && network.name.length > 0;
        }).map(function (network) {
            return {
                name: network.name.slice(0, 16),
                rxPerSecond: numberIn(network.rxPerSecond, 0, Number.MAX_VALUE) ? network.rxPerSecond : null,
                txPerSecond: numberIn(network.txPerSecond, 0, Number.MAX_VALUE) ? network.txPerSecond : null
            };
        });
    }
    return parsed;
}

function parseProcessMonitor(body) {
    var result;
    try { result = JSON.parse(String(body || '')); }
    catch (e) { return null; }
    var memory = result && result.memory;
    if (!memory || !numberIn(memory.totalBytes, 1, Number.MAX_VALUE) || !Array.isArray(result.processes)) return null;
    var processes = result.processes.slice(0, 2048).map(function (entry) {
        if (!entry || typeof entry.name !== 'string' || !entry.name || entry.name.length > 128) return null;
        var appId = typeof entry.appId === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(entry.appId)
            ? entry.appId : null;
        return {
            name: entry.name,
            appId: appId,
            rssBytes: numberIn(entry.rssBytes, 0, Number.MAX_VALUE) ? entry.rssBytes : null,
            cpuPercent: numberIn(entry.cpuPercent, 0, 12800) ? entry.cpuPercent : null
        };
    }).filter(Boolean);
    return { totalMemoryBytes: memory.totalBytes, processes: processes };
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

function request(callback, customPort, force) {
    var finished = false;
    var activeRequest = null;
    var activeTimer = null;
    var endpoints;
    try { endpoints = endpointCandidates(os.networkInterfaces(), customPort); }
    catch (e) { endpoints = endpointCandidates({}, customPort); }
    var deadline = setTimeout(function () { finish(null, 'discovery-timeout'); }, DISCOVERY_TIMEOUT_MS);

    function finish(value, reason) {
        if (finished) return;
        finished = true;
        clearTimeout(deadline);
        clearTimeout(activeTimer);
        if (activeRequest) activeRequest.abort();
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
        activeTimer = timer;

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
                path: '/monitor?scope=summary' + (force ? '&refresh=1' : ''),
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
            activeRequest = requestHandle;
            requestHandle.on('error', function () { next(prefix + 'unreachable'); });
        } catch (e) {
            next(prefix + 'request-error');
        }
    }

    attempt(0, null);
}

function looksLikeVetro(body) {
    var value;
    try { value = JSON.parse(String(body || '')); } catch (e) { return false; }
    return !!value && typeof value.connected === 'boolean' && value.agent !== null && typeof value.agent === 'object';
}

function probe(endpoint, callback) {
    var finished = false;
    var requestHandle = null;
    var timer = setTimeout(function () {
        if (requestHandle) requestHandle.abort();
        finish(false);
    }, REQUEST_TIMEOUT_MS);
    function finish(found) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        callback(found);
    }
    try {
        requestHandle = http.get({
            host: endpoint.host,
            port: endpoint.port,
            path: '/exec',
            headers: { Accept: 'application/json' }
        }, function (response) {
            var body = '';
            if (response.statusCode !== 200) {
                response.resume();
                finish(false);
                return;
            }
            response.setEncoding('utf8');
            response.on('data', function (chunk) {
                if (body.length < 4096) body += chunk;
            });
            response.on('end', function () { finish(looksLikeVetro(body)); });
            response.on('error', function () { finish(false); });
        });
        requestHandle.on('error', function () { finish(false); });
    } catch (e) {
        finish(false);
    }
}

function findProcessEndpoint(customPort, callback) {
    var endpoints;
    try { endpoints = endpointCandidates(os.networkInterfaces(), customPort); }
    catch (e) { endpoints = endpointCandidates({}, customPort); }
    var finished = false;
    var deadline = setTimeout(function () { end(null); }, DISCOVERY_TIMEOUT_MS);
    function end(endpoint) {
        if (finished) return;
        finished = true;
        clearTimeout(deadline);
        callback(endpoint);
    }
    function attempt(index) {
        if (finished) return;
        if (index >= endpoints.length) {
            end(null);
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

function requestProcesses(callback, customPort) {
    findProcessEndpoint(customPort, function (endpoint) {
        if (!endpoint) {
            callback(null, 'vetro-not-found');
            return;
        }
        var finished = false;
        var requestHandle = null;
        var timer = setTimeout(function () {
            if (requestHandle) requestHandle.abort();
            finish(null, 'vetro-process-timeout');
        }, PROCESS_REQUEST_TIMEOUT_MS);
        function finish(value, reason) {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            callback(value, reason || null);
        }
        try {
            requestHandle = http.get({
                host: endpoint.host,
                port: endpoint.port,
                path: '/monitor?scope=full&refresh=1',
                headers: { Accept: 'application/json' }
            }, function (response) {
                if (response.statusCode !== 200) {
                    response.resume();
                    finish(null, 'vetro-http-' + response.statusCode);
                    return;
                }
                var body = '';
                response.setEncoding('utf8');
                response.on('data', function (chunk) {
                    if (finished) return;
                    body += chunk;
                    if (body.length > MAX_PROCESS_BODY_CHARS) {
                        if (requestHandle) requestHandle.abort();
                        finish(null, 'vetro-process-response-too-large');
                    }
                });
                response.on('end', function () {
                    var value = parseProcessMonitor(body);
                    finish(value, value ? null : 'vetro-process-invalid-response');
                });
                response.on('error', function () { finish(null, 'vetro-process-response-error'); });
            });
            requestHandle.on('error', function () { finish(null, 'vetro-process-unreachable'); });
        } catch (e) {
            finish(null, 'vetro-process-request-error');
        }
    });
}

module.exports = {
    parseMonitor: parseMonitor,
    parseProcessMonitor: parseProcessMonitor,
    requestProcesses: requestProcesses,
    normalizePort: normalizePort,
    hostCandidates: hostCandidates,
    endpointCandidates: endpointCandidates,
    request: request,
    REQUEST_TIMEOUT_MS: REQUEST_TIMEOUT_MS,
    DISCOVERY_TIMEOUT_MS: DISCOVERY_TIMEOUT_MS
};
