/*
 * Shared TV resource access. Home uses only lightweight Tizen readings; the resource details page
 * explicitly requests the local Vetro bridge for exact RAM totals and additional monitor metrics.
 * When Vetro is unavailable, memory falls back to Tizen's status (or N/A), never guessed bytes.
 */
(function () {
    'use strict';

    function getProp(aspect) {
        return new Promise(function (resolve) {
            if (!window.tizen || !tizen.systeminfo || typeof tizen.systeminfo.getPropertyValue !== 'function') {
                resolve({ ok: false, error: 'systeminfo is not available' });
                return;
            }
            try {
                tizen.systeminfo.getPropertyValue(aspect, function (value) {
                    resolve({ ok: true, value: value });
                }, function (e) {
                    resolve({ ok: false, error: DevLog.errorText(e) });
                });
            } catch (e) {
                resolve({ ok: false, error: DevLog.errorText(e) });
            }
        });
    }

    function bytes(n) {
        if (typeof n !== 'number' || !isFinite(n) || n < 0) return '—';
        var units = ['B', 'KB', 'MB', 'GB', 'TB'];
        var i = 0;
        while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
        return (i === 0 ? n : n.toFixed(1)) + ' ' + units[i];
    }

    function pct(n) {
        return Math.round(Math.max(0, Math.min(1, n)) * 100) + '%';
    }

    // "20.4/32 GB" — both figures in the same unit (always GB; a TV's storage is never small
    // enough to need MB, and mixed units in a ratio like this read worse than one decimal place).
    function gbPair(used, total) {
        if (typeof used !== 'number' || typeof total !== 'number' || !isFinite(total) || total <= 0) return '—';
        var gb = 1024 * 1024 * 1024;
        var round = function (n) {
            var v = n / gb;
            return v >= 10 ? Math.round(v) : Math.round(v * 10) / 10;
        };
        return round(used) + '/' + round(total) + ' GB';
    }

    function finiteRange(value, min, max) {
        return typeof value === 'number' && isFinite(value) && value >= min && value <= max;
    }

    function parseVetroResources(payload) {
        var source = payload && payload.ok === true ? payload.resources : null;
        var memory = source && source.memory;
        if (!memory || !finiteRange(memory.totalBytes, 1, Number.MAX_VALUE)
            || !finiteRange(memory.availableBytes, 0, memory.totalBytes)) return null;
        var resources = {
            memory: {
                totalBytes: memory.totalBytes,
                availableBytes: memory.availableBytes,
                usedBytes: memory.totalBytes - memory.availableBytes
            },
            swap: null,
            zram: null,
            cpuPercent: finiteRange(source.cpuPercent, 0, 100) ? source.cpuPercent : null,
            cores: [],
            coreCount: finiteRange(source.coreCount, 1, 128) ? Math.floor(source.coreCount) : null,
            frequencyMHz: finiteRange(source.frequencyMHz, 1, 10000) ? source.frequencyMHz : null,
            temperatureC: finiteRange(source.temperatureC, -20, 200) ? source.temperatureC : null,
            loadAverage: null,
            storage: null,
            network: [],
            uptimeSeconds: finiteRange(source.uptimeSeconds, 0, Number.MAX_VALUE) ? source.uptimeSeconds : null
        };
        if (memory.swap && finiteRange(memory.swap.totalBytes, 0, Number.MAX_VALUE)
            && finiteRange(memory.swap.freeBytes, 0, memory.swap.totalBytes)) {
            resources.swap = {
                totalBytes: memory.swap.totalBytes,
                freeBytes: memory.swap.freeBytes,
                usedBytes: memory.swap.totalBytes - memory.swap.freeBytes
            };
        }
        var zram = source.zram;
        if (zram && finiteRange(zram.logicalBytes, 0, Number.MAX_VALUE)
            && finiteRange(zram.compressedBytes, 0, Number.MAX_VALUE)
            && finiteRange(zram.physicalBytes, 0, Number.MAX_VALUE)) {
            resources.zram = {
                logicalBytes: zram.logicalBytes,
                compressedBytes: zram.compressedBytes,
                physicalBytes: zram.physicalBytes,
                swapTotalBytes: resources.swap && resources.swap.totalBytes > 0 ? resources.swap.totalBytes : null
            };
        }
        if (Array.isArray(source.cores)) {
            resources.cores = source.cores.slice(0, 8).map(function (core, index) {
                return {
                    name: String(core && core.name || 'CPU' + index).slice(0, 12),
                    percent: core && finiteRange(core.percent, 0, 100) ? core.percent : null
                };
            });
        }
        if (Array.isArray(source.loadAverage) && source.loadAverage.length === 3
            && source.loadAverage.every(function (value) { return finiteRange(value, 0, Number.MAX_VALUE); })) {
            resources.loadAverage = source.loadAverage.slice(0, 3);
        }
        var storage = source.storage;
        if (storage && finiteRange(storage.totalBytes, 1, Number.MAX_VALUE)
            && finiteRange(storage.availableBytes, 0, storage.totalBytes)) {
            resources.storage = {
                totalBytes: storage.totalBytes,
                usedBytes: finiteRange(storage.usedBytes, 0, storage.totalBytes)
                    ? storage.usedBytes : storage.totalBytes - storage.availableBytes,
                availableBytes: storage.availableBytes,
                usedPercent: finiteRange(storage.usedPercent, 0, 100) ? storage.usedPercent : null,
                mount: String(storage.mount || '').slice(0, 32)
            };
        }
        if (Array.isArray(source.network)) {
            resources.network = source.network.slice(0, 8).filter(function (network) {
                return network && network.name;
            }).map(function (network) {
                return {
                    name: String(network.name).slice(0, 16),
                    rxPerSecond: finiteRange(network.rxPerSecond, 0, Number.MAX_VALUE) ? network.rxPerSecond : null,
                    txPerSecond: finiteRange(network.txPerSecond, 0, Number.MAX_VALUE) ? network.txPerSecond : null
                };
            });
        }
        return resources;
    }

    function configuredVetroPort() {
        var prefs = window.Prefs && typeof window.Prefs.get === 'function' ? window.Prefs.get() : null;
        var port = Number(prefs && prefs.appearance && prefs.appearance.vetroPort);
        return isFinite(port) && Math.floor(port) === port && port >= 1024 && port <= 65535 ? port : 0;
    }

    var vetroBridgeIssueLogged = false;

    function logVetroBridgeIssue(reason) {
        if (vetroBridgeIssueLogged) return;
        vetroBridgeIssueLogged = true;
        if (!DevLog || typeof DevLog.log !== 'function') return;
        var safeReason = String(reason || 'unavailable').replace(/[^a-z0-9-]/gi, '').slice(0, 32) || 'unavailable';
        DevLog.log('Vetro RAM bridge: ' + safeReason);
    }

    // The browser widget cannot read Vetro's monitor route directly (its local API intentionally
    // rejects opaque-origin pages). The packaged Tizen service is a loopback-only read-only bridge.
    function getVetroResources(force) {
        return new Promise(function (resolve) {
            var xhr;
            try {
                xhr = new XMLHttpRequest();
                var configuredPort = configuredVetroPort();
                var query = [];
                if (configuredPort) query.push('port=' + configuredPort);
                if (force) query.push('force=1');
                var url = 'http://127.0.0.1:8123/resources' + (query.length ? '?' + query.join('&') : '');
                xhr.open('GET', url, true);
                xhr.timeout = 2000;
                xhr.onload = function () {
                    if (xhr.status < 200 || xhr.status >= 300) {
                        logVetroBridgeIssue('local-http-' + xhr.status);
                        resolve(null);
                        return;
                    }
                    try {
                        var payload = JSON.parse(xhr.responseText || '');
                        var memory = parseVetroResources(payload);
                        if (!memory) logVetroBridgeIssue(payload && payload.reason ? payload.reason : 'invalid-response');
                        resolve(memory);
                    } catch (e) {
                        logVetroBridgeIssue('invalid-json');
                        resolve(null);
                    }
                };
                xhr.onerror = function () { logVetroBridgeIssue('local-service-unreachable'); resolve(null); };
                xhr.ontimeout = function () { logVetroBridgeIssue('local-service-timeout'); resolve(null); };
                xhr.send();
            } catch (e) {
                logVetroBridgeIssue('local-request-error');
                resolve(null);
            }
        });
    }

    // CPU / coarse memory status / storage come from Tizen. Vetro is queried only by explicit callers.
    function snapshot(options) {
        options = options || {};
        var vetro = options.includeVetro === true
            ? getVetroResources(options.forceVetro === true) : Promise.resolve(null);
        return Promise.all([getProp('CPU'), getProp('MEMORY'), getProp('STORAGE'), vetro]).then(function (res) {
            var vetroResources = res[3];
            return {
                cpu: res[0], memory: res[1], storage: res[2],
                vetroMemory: vetroResources && vetroResources.memory,
                vetroResources: vetroResources
            };
        });
    }

    function errText(e) {
        if (!e) return 'no error';
        return (e.name || 'Error') + ': ' + (e.message || String(e));
    }

    // Lab-only: ask the device directly whether CPU/MEMORY/STORAGE are actually implemented here,
    // and what they return — same "ask the device" approach as platform-probe.js, since whether
    // a documented aspect is really there varies by firmware and cannot be assumed from the spec.
    function probe() {
        DevLog.log('--- systeminfo probe start ---');
        if (!window.tizen || !tizen.systeminfo) {
            DevLog.log('  tizen.systeminfo is absent (browser preview, or the TV denied it)');
            DevLog.log('--- systeminfo probe end ---');
            return;
        }
        ['CPU', 'MEMORY', 'STORAGE'].forEach(function (aspect) {
            try {
                tizen.systeminfo.getPropertyValue(aspect, function (value) {
                    DevLog.log('  ' + aspect + ' -> ' + JSON.stringify(value));
                }, function (e) {
                    DevLog.log('  ' + aspect + ' threw ' + errText(e));
                });
            } catch (e) {
                DevLog.log('  ' + aspect + ' call itself threw ' + errText(e));
            }
        });
        DevLog.log('--- systeminfo probe end (async results above may lag this line) ---');
    }

    window.SystemInfo = {
        getProp: getProp,
        bytes: bytes,
        pct: pct,
        gbPair: gbPair,
        snapshot: snapshot,
        actions: function () {
            return [{ label: 'System info probe: CPU / Memory / Storage', run: probe }];
        }
    };
})();
