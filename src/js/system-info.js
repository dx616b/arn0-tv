/*
 * Shared TV resource access for the optional Home strip. Tizen supplies CPU load, coarse memory
 * status and real storage capacity. A small local service can also read Vetro's RAM totals; when
 * unavailable, the UI falls back to Tizen's status (or N/A), never a guessed byte count.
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

    function parseVetroMemory(payload) {
        var memory = payload && payload.ok === true ? payload.memory : null;
        if (!memory || typeof memory.totalBytes !== 'number' || !isFinite(memory.totalBytes) || memory.totalBytes <= 0
            || typeof memory.availableBytes !== 'number' || !isFinite(memory.availableBytes)
            || memory.availableBytes < 0 || memory.availableBytes > memory.totalBytes) return null;
        var resources = {
            memory: {
                totalBytes: memory.totalBytes,
                availableBytes: memory.availableBytes,
                usedBytes: memory.totalBytes - memory.availableBytes
            },
            swap: null,
            zram: null
        };
        if (typeof memory.swapTotalBytes === 'number' && isFinite(memory.swapTotalBytes) && memory.swapTotalBytes >= 0
            && typeof memory.swapFreeBytes === 'number' && isFinite(memory.swapFreeBytes)
            && memory.swapFreeBytes >= 0 && memory.swapFreeBytes <= memory.swapTotalBytes) {
            resources.swap = {
                totalBytes: memory.swapTotalBytes,
                freeBytes: memory.swapFreeBytes,
                usedBytes: memory.swapTotalBytes - memory.swapFreeBytes
            };
        }
        var zram = memory.zram;
        if (zram && typeof zram.logicalBytes === 'number' && isFinite(zram.logicalBytes) && zram.logicalBytes >= 0
            && typeof zram.compressedBytes === 'number' && isFinite(zram.compressedBytes) && zram.compressedBytes >= 0
            && typeof zram.physicalBytes === 'number' && isFinite(zram.physicalBytes) && zram.physicalBytes >= 0) {
            resources.zram = {
                logicalBytes: zram.logicalBytes,
                compressedBytes: zram.compressedBytes,
                physicalBytes: zram.physicalBytes
            };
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
    function getVetroMemory() {
        return new Promise(function (resolve) {
            var xhr;
            try {
                xhr = new XMLHttpRequest();
                var configuredPort = configuredVetroPort();
                var url = 'http://127.0.0.1:8123/memory' + (configuredPort ? '?port=' + configuredPort : '');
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
                        var memory = parseVetroMemory(payload);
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

    // CPU / coarse memory status / storage come from Tizen; Vetro adds RAM totals, swap and ZRAM.
    function snapshot() {
        return Promise.all([getProp('CPU'), getProp('MEMORY'), getProp('STORAGE'), getVetroMemory()]).then(function (res) {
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
