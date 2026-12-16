/*
 * Shared TV resource access. Home and Resource details prefer readings from the local companion,
 * falling back to Tizen only where a companion reading is unavailable. Vetro is never required for
 * ordinary resource monitoring.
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
        var port = Number(prefs && prefs.vetro && prefs.vetro.port);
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

    // on-boot does not guarantee that the service is running immediately after installing/updating
    // the widget. Tizen 9/10 require wrt:service to start packaged web services reliably.
    function startResourceBridge() {
        var application = window.tizen && tizen.application;
        if (window.__TIZEN_MOCK__ || !application || typeof application.getCurrentApplication !== 'function') {
            return Promise.resolve(null);
        }
        return new Promise(function (resolve) {
            var settled = false;
            var fallbackStarted = false;
            var wrtAttempted = false;
            var timer = null;
            // The Lab log is the only place a TV-side start failure is visible: the calls themselves
            // resolve either way. One line per attempt, throttled by the callers.
            function note(message) {
                if (DevLog && typeof DevLog.log === 'function') DevLog.log('Companion: ' + message);
            }
            function finish(reason) {
                if (settled) return;
                settled = true;
                if (timer !== null) clearTimeout(timer);
                note(reason ? 'not started (' + reason + ')' : '/cpu answered on 8123');
                resolve(reason || null);
            }
            function waitUntilReady(remaining, onTimeout) {
                if (settled) return;
                var xhr;
                try {
                    xhr = new XMLHttpRequest();
                    xhr.open('GET', 'http://127.0.0.1:8123/cpu', true);
                    xhr.timeout = 1500;
                    xhr.onload = function () {
                        if (xhr.status === 200) finish(null);
                        else retry();
                    };
                    xhr.onerror = retry;
                    xhr.ontimeout = retry;
                    xhr.send();
                } catch (e) { retry(); }
                function retry() {
                    if (settled) return;
                    if (remaining <= 1) onTimeout();
                    else timer = setTimeout(function () { waitUntilReady(remaining - 1, onTimeout); }, 1000);
                }
            }
            function startLegacyService(afterLaunch) {
                if (fallbackStarted || settled) return;
                fallbackStarted = true;
                note('launching ' + afterLaunch.serviceId + ' with application.launch' +
                    (wrtAttempted ? ' (fallback)' : ' (wrt:service unavailable)'));
                if (typeof application.launch !== 'function') {
                    finish('service-start-unavailable');
                    return;
                }
                var launchTimer = setTimeout(function () { finish('service-start-timeout'); }, 3000);
                try {
                    application.launch(afterLaunch.serviceId, function () {
                        clearTimeout(launchTimer);
                        if (afterLaunch.pollAfterLaunch) waitUntilReady(5, function () { finish('service-start-timeout'); });
                        else finish(null);
                    }, function (error) {
                        clearTimeout(launchTimer);
                        finish('service-start-' + String(error && error.name || 'failed').toLowerCase());
                    });
                } catch (e) {
                    clearTimeout(launchTimer);
                    finish('service-start-' + String(e && e.name || 'failed').toLowerCase());
                }
            }
            try {
                var info = application.getCurrentApplication().appInfo;
                var packageId = info.packageId || String(info.id || '').split('.')[0];
                if (!/^[a-z0-9]{10}$/i.test(packageId)) {
                    finish('service-identity-unavailable');
                    return;
                }
                var serviceId = packageId + '.svc';
                var Service = window.arn0Service;
                if (typeof Service !== 'function') {
                    startLegacyService({ serviceId: serviceId, pollAfterLaunch: false });
                    return;
                }
                try {
                    wrtAttempted = true;
                    note('starting ' + serviceId + ' with wrt:service');
                    var startResult = new Service(serviceId).start();
                    // Tizen 10 may leave this promise pending even after the service starts.
                    if (startResult && typeof startResult.catch === 'function') {
                        startResult.catch(function () {
                            startLegacyService({ serviceId: serviceId, pollAfterLaunch: true });
                        });
                    }
                } catch (e) {
                    startLegacyService({ serviceId: serviceId, pollAfterLaunch: true });
                    return;
                }
                waitUntilReady(10, function () {
                    startLegacyService({ serviceId: serviceId, pollAfterLaunch: true });
                });
            } catch (e) {
                finish('service-start-' + String(e && e.name || 'failed').toLowerCase());
            }
        });
    }

    // The widget cannot read Vetro's monitor route directly. Keep the loopback-only bridge and
    // allow its bounded port discovery to finish; retry connection failures while it starts.
    function readVetroResources(force, retries) {
        return new Promise(function (resolve) {
            var xhr;
            var settled = false;
            function fail(reason, retry) {
                if (settled) return;
                settled = true;
                if (retry && retries > 0) {
                    setTimeout(function () {
                        readVetroResources(force, retries - 1).then(resolve);
                    }, 250 * Math.pow(2, 3 - retries));
                } else resolve({ resources: null, error: reason });
            }
            try {
                xhr = new XMLHttpRequest();
                var configuredPort = configuredVetroPort();
                var query = [];
                if (configuredPort) query.push('port=' + configuredPort);
                if (force) query.push('force=1');
                var url = 'http://127.0.0.1:8123/resources' + (query.length ? '?' + query.join('&') : '');
                xhr.open('GET', url, true);
                xhr.timeout = 12000; // The service bounds its port scan to six seconds.
                xhr.onload = function () {
                    if (settled) return;
                    if (xhr.status < 200 || xhr.status >= 300) {
                        fail('local-http-' + xhr.status, false);
                        return;
                    }
                    try {
                        var payload = JSON.parse(xhr.responseText || '');
                        var resources = parseVetroResources(payload);
                        if (!resources) {
                            fail(payload && payload.reason || 'invalid-response', false);
                            return;
                        }
                        settled = true;
                        resolve({ resources: resources, error: null });
                    } catch (e) {
                        fail('invalid-json', false);
                    }
                };
                xhr.onerror = function () { fail('local-service-unreachable', true); };
                xhr.ontimeout = function () { fail('local-service-timeout', false); };
                xhr.send();
            } catch (e) {
                fail('local-request-error', false);
            }
        });
    }

    function getVetroResources(force) {
        return startResourceBridge().then(function (startError) {
            return readVetroResources(force, 3).then(function (result) {
                if (result.error) {
                    if (startError && result.error === 'local-service-unreachable') result.error = startError;
                    logVetroBridgeIssue(result.error);
                }
                return result;
            });
        });
    }

    function parseCompanionCpu(data) {
        if (!data || data.ok !== true || data.source !== 'all-cores' ||
                !finiteRange(data.load, 0, 1) || !finiteRange(data.coreCount, 1, 256) ||
                Math.floor(data.coreCount) !== data.coreCount) return null;
        var value = { load: data.load, coreCount: data.coreCount, source: 'all-cores' };
        var memory = data.memory && data.memory.ok === true ? data.memory.value : null;
        if (memory && finiteRange(memory.totalBytes, 1, Number.MAX_VALUE) &&
                finiteRange(memory.availableBytes, 0, memory.totalBytes) &&
                ['NORMAL', 'WARNING', 'CRITICAL'].indexOf(memory.status) >= 0) {
            value.memory = {
                totalBytes: memory.totalBytes,
                availableBytes: memory.availableBytes,
                status: memory.status
            };
        }
        var storage = data.storage && data.storage.ok === true ? data.storage.value : null;
        if (storage && finiteRange(storage.totalBytes, 1, Number.MAX_VALUE) &&
                finiteRange(storage.availableBytes, 0, storage.totalBytes)) {
            value.storage = {
                totalBytes: storage.totalBytes,
                availableBytes: storage.availableBytes,
                usedPercent: finiteRange(storage.usedPercent, 0, 100) ? storage.usedPercent : null,
                mount: String(storage.mount || '/opt').slice(0, 32)
            };
        }
        var temperature = data.temperature && data.temperature.ok === true && data.temperature.value[0];
        if (temperature && finiteRange(temperature.temperatureC, -20, 200)) {
            value.temperatureC = temperature.temperatureC;
        }
        return value;
    }

    var cpuPending = null;
    var cpuStartAt = null;
    var cpuStaleServiceLogged = false;

    function readCpuTotal(warmRetry) {
        return new Promise(function (resolve) {
            var xhr;
            var settled = false;
            function finish(result) {
                if (settled) return;
                settled = true;
                resolve(result);
            }
            try {
                xhr = new XMLHttpRequest();
                xhr.open('GET', 'http://127.0.0.1:8123/cpu', true);
                xhr.timeout = 2000;
                xhr.onload = function () {
                    if (settled) return;
                    if (xhr.status !== 200) {
                        finish({ ok: false, error: 'cpu-http-' + xhr.status });
                        return;
                    }
                    var data;
                    try { data = JSON.parse(xhr.responseText); }
                    catch (e) { finish({ ok: false, error: 'cpu-invalid-response' }); return; }
                    var companionCpu = parseCompanionCpu(data);
                    if (companionCpu) {
                        finish({ ok: true, value: companionCpu });
                    } else if (data && data.reason === 'warming-up' && warmRetry) {
                        settled = true;
                        setTimeout(function () { readCpuTotal(false).then(resolve); }, 300);
                    } else {
                        finish({ ok: false, error: data && data.reason === 'warming-up'
                            ? 'cpu-warming-up' : 'cpu-unavailable' });
                    }
                };
                xhr.onerror = function () { finish({ ok: false, error: 'cpu-service-unreachable' }); };
                xhr.ontimeout = function () { finish({ ok: false, error: 'cpu-service-timeout' }); };
                xhr.send();
            } catch (e) { finish({ ok: false, error: 'cpu-request-error' }); }
        });
    }

    // Home requests only this cheap aggregate endpoint, never Vetro discovery or process telemetry.
    function getCpuTotal() {
        if (window.__TIZEN_MOCK__) return getProp('CPU');
        if (cpuPending) return cpuPending;
        cpuPending = readCpuTotal(true).then(function (result) {
            var now = Date.now();
            // A 0.9.12 service is still listening on the loopback port after some in-place updates,
            // but it has no /cpu route. Ask Tizen to launch the packaged service and retry, just as
            // when the service is unreachable; throttle either recovery attempt to once per minute.
            var staleRoute = result.error === 'cpu-http-404';
            if ((!staleRoute && result.error !== 'cpu-service-unreachable') ||
                    (cpuStartAt !== null && now - cpuStartAt < 60000)) return result;
            cpuStartAt = now;
            return startResourceBridge().then(function () { return readCpuTotal(true); }).then(function (retry) {
                if (staleRoute && retry.error === 'cpu-http-404') {
                    if (!cpuStaleServiceLogged && DevLog && typeof DevLog.log === 'function') {
                        cpuStaleServiceLogged = true;
                        DevLog.log('Home CPU: old resource service still running after update; restart the TV to reload it');
                    }
                    return { ok: false, error: 'cpu-service-stale' };
                }
                return retry;
            });
        }).then(function (result) {
            cpuPending = null;
            return result;
        });
        return cpuPending;
    }

    // Home opts into all-core CPU sampling; Details retains its existing Tizen/Vetro sources.
    function snapshot(options) {
        options = options || {};
        var vetro = options.includeVetro === true
            ? getVetroResources(options.forceVetro === true) : Promise.resolve({ resources: null, error: null });
        var cpu = options.includeCpuTotal === true ? getCpuTotal() : getProp('CPU');
        return Promise.all([cpu, getProp('MEMORY'), getProp('STORAGE'), vetro]).then(function (res) {
            var vetroResources = res[3].resources;
            var memory = res[1];
            var storage = res[2];
            var companion = res[0] && res[0].ok && res[0].value;
            if (options.includeCpuTotal === true && companion && companion.memory) {
                memory = { ok: true, value: companion.memory };
            }
            if (options.includeCpuTotal === true && companion && companion.storage) {
                storage = { ok: true, value: { units: [{
                    capacity: companion.storage.totalBytes,
                    availableCapacity: companion.storage.availableBytes
                }] } };
            }
            return {
                cpu: res[0], memory: memory, storage: storage,
                memorySource: companion && companion.memory ? 'companion' : 'tizen',
                storageSource: companion && companion.storage ? 'companion' : 'tizen',
                vetroMemory: vetroResources && vetroResources.memory,
                vetroResources: vetroResources,
                vetroError: res[3].error
            };
        });
    }

    function errText(e) {
        if (!e) return 'no error';
        return (e.name || 'Error') + ': ' + (e.message || String(e));
    }

    function requestCompanionSystemStats(retries, endpoint, errorPrefix, timeoutMs) {
        endpoint = endpoint || '/system';
        errorPrefix = errorPrefix || 'system';
        return new Promise(function (resolve) {
            var xhr;
            var settled = false;
            function finish(result, retry) {
                if (settled) return;
                settled = true;
                if (retry && retries > 0) {
                    setTimeout(function () {
                        requestCompanionSystemStats(retries - 1, endpoint, errorPrefix, timeoutMs).then(resolve);
                    }, 300);
                } else resolve(result);
            }
            try {
                xhr = new XMLHttpRequest();
                xhr.open('GET', 'http://127.0.0.1:8123' + endpoint, true);
                xhr.timeout = timeoutMs || 5000;
                xhr.onload = function () {
                    if (xhr.status !== 200) {
                        finish({ ok: false, error: errorPrefix + '-http-' + xhr.status }, false);
                        return;
                    }
                    try {
                        var payload = JSON.parse(xhr.responseText || '');
                        finish(payload && payload.ok === true ? { ok: true, value: payload } : {
                            ok: false, error: payload && payload.reason || errorPrefix + '-invalid-response'
                        }, false);
                    } catch (e) {
                        finish({ ok: false, error: errorPrefix + '-invalid-json' }, false);
                    }
                };
                xhr.onerror = function () { finish({ ok: false, error: 'companion-unreachable' }, true); };
                xhr.ontimeout = function () { finish({ ok: false, error: 'companion-timeout' }, true); };
                xhr.send();
            } catch (e) {
                finish({ ok: false, error: errorPrefix + '-request-error' }, false);
            }
        });
    }

    function localSystemStats() {
        return requestCompanionSystemStats(0).then(function (result) {
            if (result.ok || result.error !== 'companion-unreachable') return result;
            return startResourceBridge().then(function () { return requestCompanionSystemStats(2); });
        });
    }

    function localProcessProbe() {
        return requestCompanionSystemStats(0, '/process-probe', 'process-probe').then(function (result) {
            if (result.ok || result.error !== 'companion-unreachable') return result;
            return startResourceBridge().then(function () {
                return requestCompanionSystemStats(2, '/process-probe', 'process-probe');
            });
        });
    }

    function processVisibility(source) {
        if (source !== 'vetro') {
            return localProcessProbe().then(function (result) {
                result.source = 'local';
                return result;
            });
        }
        var prefs = window.Prefs && typeof window.Prefs.get === 'function' ? window.Prefs.get() : null;
        if (!prefs || !prefs.vetro || prefs.vetro.enabled !== true) {
            return localProcessProbe().then(function (fallback) {
                fallback.source = 'local-fallback';
                fallback.vetroError = 'vetro-disabled';
                return fallback;
            });
        }
        var port = configuredVetroPort();
        var endpoint = '/vetro-processes' + (port ? '?port=' + encodeURIComponent(port) : '');
        return requestCompanionSystemStats(0, endpoint, 'vetro-processes', 15000).then(function (result) {
            if (result.ok) {
                result.source = 'vetro';
                return result;
            }
            var vetroError = result.error || 'vetro-processes-unavailable';
            return localProcessProbe().then(function (fallback) {
                fallback.source = fallback.ok ? 'local-fallback' : 'unavailable';
                fallback.vetroError = vetroError;
                return fallback;
            });
        });
    }

    function vetroStatus() {
        var prefs = window.Prefs && typeof window.Prefs.get === 'function' ? window.Prefs.get() : null;
        if (!prefs || !prefs.vetro || prefs.vetro.enabled !== true) {
            return Promise.resolve({ ok: false, reason: 'vetro-disabled' });
        }
        var port = configuredVetroPort();
        var endpoint = '/vetro-status' + (port ? '?port=' + encodeURIComponent(port) : '');
        function requestStatus() {
            return requestCompanionSystemStats(0, endpoint, 'vetro-status', 18000);
        }
        return requestStatus().then(function (result) {
            if (result.ok || result.error !== 'companion-unreachable') return result.ok
                ? { ok: true, value: result.value } : { ok: false, reason: result.error };
            return startResourceBridge().then(requestStatus).then(function (retry) {
                return retry.ok ? { ok: true, value: retry.value } : { ok: false, reason: retry.error };
            });
        });
    }

    function probeCompanionProcesses() {
        DevLog.log('--- Companion process visibility probe start ---');
        return localProcessProbe().then(function (result) {
            if (!result.ok || !result.value || !result.value.ok) {
                DevLog.log('  process probe unavailable -> ' + String(result && result.error ||
                    result && result.value && result.value.reason || 'unknown'));
            } else {
                var stats = result.value.value || {};
                DevLog.log('  service UID -> ' + String(stats.serviceUid == null ? 'unknown' : stats.serviceUid));
                DevLog.log('  own stat/status readable -> ' + stats.selfCpuCountersReadable + '/' + stats.selfMemoryReadable);
                DevLog.log('  other processes -> ' + stats.otherProcessesVisible + ' visible; checked ' +
                    stats.checkedOtherProcesses + '; CPU counters ' + stats.otherCpuCountersReadable +
                    '; RAM status ' + stats.otherMemoryReadable + (stats.scanLimited ? ' (scan limited)' : ''));
                (stats.topByRss || []).forEach(function (entry) {
                    DevLog.log('  top RSS process -> ' + entry.name + ': ' + bytes(entry.rssBytes) +
                        ', CPU ' + (typeof entry.cpuPercent === 'number' ? entry.cpuPercent.toFixed(1) + '%' : 'waiting for next sample'));
                });
                DevLog.log('  app IDs not inspected; only process names and RSS are read');
            }
            DevLog.log('--- Companion process visibility probe end ---');
        }, function (error) {
            DevLog.log('  process probe failed -> ' + errText(error));
            DevLog.log('--- Companion process visibility probe end ---');
        });
    }

    function probeHomeCompanion() {
        DevLog.log('--- Home companion stats probe start ---');
        return getCpuTotal().then(function (result) {
            var value = result && result.value;
            if (result && result.ok && value) {
                DevLog.log('  CPU -> load=' + result.value.load + ', cores=' + result.value.coreCount);
            } else {
                DevLog.log('  CPU unavailable -> ' + String(result && result.error || 'unknown'));
            }
            if (value && value.memory) {
                DevLog.log('  RAM -> available=' + bytes(value.memory.availableBytes) +
                    ' / ' + bytes(value.memory.totalBytes));
            } else {
                DevLog.log('  RAM unavailable from companion');
            }
            if (value && value.storage) {
                DevLog.log('  Storage -> free=' + bytes(value.storage.availableBytes) +
                    ' / ' + bytes(value.storage.totalBytes) + ' (' + value.storage.mount + ')');
            } else {
                DevLog.log('  Storage unavailable from companion');
            }
            if (value && typeof value.temperatureC === 'number') {
                DevLog.log('  Temperature -> ' + Math.round(value.temperatureC) + ' °C');
            } else {
                DevLog.log('  Temperature unavailable from companion');
            }
            DevLog.log('--- Home companion stats probe end ---');
        }, function (error) {
            DevLog.log('  companion request failed -> ' + errText(error));
            DevLog.log('--- Home companion stats probe end ---');
        });
    }

    window.SystemInfo = {
        getProp: getProp,
        bytes: bytes,
        pct: pct,
        gbPair: gbPair,
        snapshot: snapshot,
        localSystemStats: localSystemStats,
        processVisibility: processVisibility,
        vetroStatus: vetroStatus,
        startService: startResourceBridge,
        actions: function () {
            return [
                { label: 'Home companion stats probe', run: probeHomeCompanion },
                { label: 'Companion process visibility probe', run: probeCompanionProcesses }
            ];
        }
    };
})();
