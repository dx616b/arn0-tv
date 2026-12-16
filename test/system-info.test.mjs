import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const { parseMonitor, parseProcessMonitor, normalizePort, hostCandidates, endpointCandidates, DISCOVERY_TIMEOUT_MS } = require('../src/service/vetro-memory.js');
const systemInfoSource = readFileSync(new URL('../src/js/system-info.js', import.meta.url), 'utf8');
const homeSource = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');

function loadSystemInfo(vetroPayload, memoryStatus = 'NORMAL', vetroPort = 0, options = {}) {
    const requests = [];
    const logs = [];
    const launches = [];
    const events = [];
    let connectionFailures = options.connectionFailures || 0;
    let httpFailures = options.httpFailures || 0;
    let warmups = options.warmups || 0;
    function FakeXHR() {
        this.status = 0;
        this.responseText = '';
    }
    FakeXHR.prototype.open = function (method, url) {
        this.request = { method, url };
        requests.push(this.request);
        events.push('request');
    };
    FakeXHR.prototype.send = function () {
        this.request.timeout = this.timeout;
        if (/\/vetro-processes(?:\?|$)/.test(this.request.url)) {
            this.status = options.vetroProcessStatus || 200;
            this.responseText = JSON.stringify(options.vetroProcessPayload || { ok: true, value: {} });
            this.onload();
            return;
        }
        if (/\/vetro-status(?:\?|$)/.test(this.request.url)) {
            this.status = options.vetroStatusHttp || 200;
            this.responseText = JSON.stringify(options.vetroStatusPayload || { ok: true, state: 'unknown' });
            this.onload();
            return;
        }
        if (/\/process-probe$/.test(this.request.url)) {
            this.status = options.processProbeStatus || 200;
            this.responseText = JSON.stringify(options.processProbePayload || { ok: true, value: {} });
            this.onload();
            return;
        }
        if (options.wrtService && /\/cpu$/.test(this.request.url)) {
            if (options.cpuReady) {
                this.status = 200;
                this.responseText = JSON.stringify({ ok: true, source: 'all-cores', load: 0.25, coreCount: 4 });
                this.onload();
            } else this.onerror();
            return;
        }
        if (warmups-- > 0) {
            this.status = 200;
            this.responseText = JSON.stringify({ ok: false, reason: 'warming-up' });
            this.onload();
            return;
        }
        if (options.requestTimeout) {
            this.ontimeout();
            return;
        }
        if (httpFailures-- > 0) {
            this.status = 404;
            this.responseText = JSON.stringify({ ok: false });
            this.onload();
            return;
        }
        if (vetroPayload === null || connectionFailures-- > 0) {
            this.onerror();
            return;
        }
        this.status = 200;
        this.responseText = JSON.stringify(vetroPayload);
        this.onload();
    };
    const tizen = {
        systeminfo: {
            getPropertyValue(aspect, success) {
                if (aspect === 'CPU') success({ load: 0.25 });
                else if (aspect === 'MEMORY') success({ status: memoryStatus });
                else success({ units: [] });
            }
        }
    };
    if (options.appId) {
        tizen.application = {
            getCurrentApplication: () => ({ appInfo: { id: options.appId, packageId: options.packageId } }),
            launch(id, success, failure) {
                launches.push(id);
                events.push('launch');
                if (options.launchError) failure({ name: options.launchError });
                else if (!options.launchTimeout) success();
            }
        };
    }
    const Prefs = { get: () => ({ vetro: { enabled: options.vetroEnabled !== false, port: vetroPort } }) };
    const window = { tizen, Prefs, __TIZEN_MOCK__: options.preview === true };
    if (options.wrtService) {
        window.arn0Service = function (id) {
            this.start = () => {
                events.push('wrt-start:' + id);
                if (options.wrtStartError) throw new Error('service API failed');
                return new Promise(() => {});
            };
        };
    }
    vm.runInNewContext(systemInfoSource, {
        window,
        tizen,
        Prefs,
        XMLHttpRequest: FakeXHR,
        setTimeout: (callback, delay) => setTimeout(callback, Math.min(delay, 1)),
        clearTimeout,
        DevLog: { errorText: (error) => String(error), log: (message) => logs.push(message) }
    });
    return { SystemInfo: window.SystemInfo, requests, logs, launches, events };
}

test('Vetro host candidates prefer loopback then unique local IPv4 interfaces', () => {
    const hosts = hostCandidates({
        lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
        eth0: [
            { address: '192.168.1.6', family: 'IPv4', internal: false },
            { address: 'fe80::1', family: 'IPv6', internal: false }
        ],
        wlan0: [{ address: '192.168.1.6', family: 4, internal: false }]
    });
    assert.deepEqual(hosts, ['127.0.0.1', '192.168.1.6']);
});

test('Vetro endpoint candidates try the default and alternate ports on each local address', () => {
    const endpoints = endpointCandidates({
        eth0: [{ address: '192.168.1.6', family: 'IPv4', internal: false }]
    });
    assert.deepEqual(endpoints, [
        { host: '127.0.0.1', port: 9005 },
        { host: '192.168.1.6', port: 9005 },
        { host: '127.0.0.1', port: 8099 },
        { host: '192.168.1.6', port: 8099 },
        { host: '127.0.0.1', port: 9000 },
        { host: '192.168.1.6', port: 9000 }
    ]);
});

test('custom Vetro port is tried first and then falls back to auto ports', () => {
    const endpoints = endpointCandidates({
        eth0: [{ address: '192.168.1.6', family: 'IPv4', internal: false }]
    }, 9100);
    assert.deepEqual(endpoints.slice(0, 4), [
        { host: '127.0.0.1', port: 9100 },
        { host: '192.168.1.6', port: 9100 },
        { host: '127.0.0.1', port: 9005 },
        { host: '192.168.1.6', port: 9005 }
    ]);
    assert.equal(endpoints.some((entry) => entry.port === 8099), true);
});

test('custom Vetro port validation accepts Auto or a valid TCP port only', () => {
    assert.equal(normalizePort(undefined), 0);
    assert.equal(normalizePort(''), 0);
    assert.equal(normalizePort('9005'), 9005);
    assert.equal(normalizePort('80'), null);
    assert.equal(normalizePort('65536'), null);
    assert.equal(normalizePort('9x05'), null);
});

test('Vetro parser keeps validated resource metrics and omits raw process telemetry', () => {
    const parsed = parseMonitor(JSON.stringify({
        memory: {
            totalBytes: 4 * 1024 ** 3, availableBytes: 1024 ** 3, freeBytes: 512,
            swapTotalBytes: 1024 ** 3, swapFreeBytes: 512
        },
        zram: { logicalBytes: 512, compressedBytes: 256, physicalBytes: 128 },
        cpu: { percent: 47, cores: [{ name: 'CPU0', percent: 45 }] },
        storage: { totalBytes: 1000, usedBytes: 740, availableBytes: 260, usedPercent: 74, mount: '/opt' },
        network: [{ name: 'eth0', rxPerSecond: 52, txPerSecond: 8 }],
        uptimeSeconds: 1440,
        telemetry: { cpu_cores: 4, cpu_freq_khz: 1600000, soctemp_c: 68, loadavg: '1.2 1.0 0.8' },
        processes: [{ name: 'not forwarded' }]
    }));
    assert.equal(parsed.memory.totalBytes, 4 * 1024 ** 3);
    assert.equal(parsed.memory.availableBytes, 1024 ** 3);
    assert.equal(parsed.memory.swap.totalBytes, 1024 ** 3);
    assert.equal(parsed.memory.swap.freeBytes, 512);
    assert.equal(parsed.zram.physicalBytes, 128);
    assert.equal(parsed.temperatureC, 68);
    assert.equal(parsed.frequencyMHz, 1600);
    assert.equal(parsed.storage.mount, '/opt');
    assert.equal(parsed.network[0].name, 'eth0');
    assert.equal(parsed.processes, undefined);
    assert.equal(parsed.telemetry, undefined);
});

test('Vetro monitor parser rejects missing or impossible RAM counters', () => {
    assert.equal(parseMonitor('not json'), null);
    assert.equal(parseMonitor(JSON.stringify({ memory: { totalBytes: 0, availableBytes: 0 } })), null);
    assert.equal(parseMonitor(JSON.stringify({ memory: { totalBytes: 100, availableBytes: 101 } })), null);
});

test('Vetro process parser keeps only validated app ranking fields', () => {
    const parsed = parseProcessMonitor(JSON.stringify({
        scope: 'full',
        memory: { totalBytes: 1000 },
        processes: [
            { name: 'video-player', appId: 'Samsung.Video', rssBytes: 300, cpuPercent: 45.5, command: 'hidden' },
            { name: 'worker', appId: '../unsafe', rssBytes: 150, cpuPercent: 101 },
            { name: 'bad', appId: 'bad app', rssBytes: -1, cpuPercent: 20000 },
            { name: '', appId: 'empty', rssBytes: 10, cpuPercent: 1 }
        ]
    }));
    assert.deepEqual(parsed, {
        totalMemoryBytes: 1000,
        processes: [
            { name: 'video-player', appId: 'Samsung.Video', rssBytes: 300, cpuPercent: 45.5 },
            { name: 'worker', appId: null, rssBytes: 150, cpuPercent: 101 },
            { name: 'bad', appId: null, rssBytes: null, cpuPercent: null }
        ]
    });
    assert.equal(parseProcessMonitor('not json'), null);
    assert.deepEqual(parseProcessMonitor(JSON.stringify({ memory: { totalBytes: 100 }, processes: [] })), {
        totalMemoryBytes: 100, processes: []
    });
    assert.equal(parseProcessMonitor(JSON.stringify({ memory: { totalBytes: 100 } })), null);
});

test('system snapshot uses Vetro RAM figures when the local bridge responds', async () => {
    const { SystemInfo, requests } = loadSystemInfo({
        ok: true,
        resources: {
            memory: {
                totalBytes: 4 * 1024 ** 3, availableBytes: 1024 ** 3,
                swap: { totalBytes: 1024 ** 3, freeBytes: 512 * 1024 ** 2 }
            },
            zram: { logicalBytes: 512 * 1024 ** 2, compressedBytes: 256 * 1024 ** 2, physicalBytes: 128 * 1024 ** 2 },
            cpuPercent: 47,
            cores: [{ name: 'CPU0', percent: 47 }, { name: 'CPU1', percent: 43 }],
            coreCount: 4,
            frequencyMHz: 1600,
            temperatureC: 68,
            loadAverage: [37.33, 37.37, 29.39],
            storage: { totalBytes: 4 * 1024 ** 3, usedBytes: 3 * 1024 ** 3, availableBytes: 1024 ** 3, usedPercent: 74, mount: '/opt' },
            network: [{ name: 'eth0', rxPerSecond: 52 * 1024, txPerSecond: 8 * 1024 }],
            uptimeSeconds: 1440
        }
    });
    const snapshot = await SystemInfo.snapshot({ includeVetro: true });
    assert.equal(snapshot.vetroMemory.totalBytes, 4 * 1024 ** 3);
    assert.equal(snapshot.vetroMemory.availableBytes, 1024 ** 3);
    assert.equal(snapshot.vetroMemory.usedBytes, 3 * 1024 ** 3);
    assert.equal(snapshot.vetroResources.swap.usedBytes, 512 * 1024 ** 2);
    assert.equal(snapshot.vetroResources.zram.physicalBytes, 128 * 1024 ** 2);
    assert.equal(snapshot.vetroResources.zram.swapTotalBytes, 1024 ** 3);
    assert.equal(snapshot.vetroResources.temperatureC, 68);
    assert.equal(snapshot.vetroResources.coreCount, 4);
    assert.equal(snapshot.vetroResources.frequencyMHz, 1600);
    assert.equal(snapshot.vetroResources.network[0].name, 'eth0');
    assert.equal(requests[0].method, 'GET');
    assert.equal(requests[0].url, 'http://127.0.0.1:8123/resources');
});

test('system snapshot passes a saved custom Vetro port to the local bridge', async () => {
    const { SystemInfo, requests } = loadSystemInfo({
        ok: true,
        resources: { memory: { totalBytes: 4 * 1024 ** 3, availableBytes: 1024 ** 3 } }
    }, 'NORMAL', 9005);
    await SystemInfo.snapshot({ includeVetro: true, forceVetro: true });
    assert.equal(requests[0].url, 'http://127.0.0.1:8123/resources?port=9005&force=1');
});

test('default snapshot uses the TV readings without polling Vetro', async () => {
    const { SystemInfo, requests } = loadSystemInfo({
        ok: true,
        resources: { memory: { totalBytes: 4 * 1024 ** 3, availableBytes: 1024 ** 3 } }
    });
    const snapshot = await SystemInfo.snapshot();
    assert.equal(snapshot.memory.value.status, 'NORMAL');
    assert.equal(snapshot.memorySource, 'tizen');
    assert.equal(snapshot.storageSource, 'tizen');
    assert.equal(snapshot.vetroMemory, null);
    assert.equal(requests.length, 0);
});

test('system snapshot logs a Vetro monitor failure reason from the local service', async () => {
    const { SystemInfo, logs } = loadSystemInfo({ ok: false, reason: 'http-503' }, 'NORMAL');
    const snapshot = await SystemInfo.snapshot({ includeVetro: true });
    assert.equal(snapshot.vetroMemory, null);
    assert.equal(snapshot.memory.value.status, 'NORMAL');
    assert.equal(logs[0], 'Vetro RAM bridge: http-503');
});

test('system snapshot keeps the TV memory status and logs when Vetro is unavailable', async () => {
    const { SystemInfo, logs } = loadSystemInfo(null, 'WARNING');
    const snapshot = await SystemInfo.snapshot({ includeVetro: true });
    assert.equal(snapshot.vetroMemory, null);
    assert.equal(snapshot.memory.value.status, 'WARNING');
    assert.equal(logs[0], 'Vetro RAM bridge: local-service-unreachable');
    assert.equal(snapshot.vetroError, 'local-service-unreachable');
});

test('resource samples explicitly start the matching release or test service first', async () => {
    for (const appId of ['Arn0Lnchr0.Launcher', 'Arn0Lnchr5.MemoryProbe']) {
        const { SystemInfo, launches, events, requests } = loadSystemInfo({
            ok: true, resources: { memory: { totalBytes: 1000, availableBytes: 500 } }
        }, 'NORMAL', 9005, { appId });
        const snapshot = await SystemInfo.snapshot({ includeVetro: true });
        assert.deepEqual(launches, [appId.split('.')[0] + '.svc']);
        assert.deepEqual(events, ['launch', 'request']);
        assert.ok(requests[0].timeout > DISCOVERY_TIMEOUT_MS);
        assert.equal(snapshot.vetroResources.memory.totalBytes, 1000);
        assert.equal(snapshot.vetroError, null);
    }
});

test('Tizen web-service API starts the companion and waits for /cpu readiness', async () => {
    const { SystemInfo, requests, launches, events, logs } = loadSystemInfo({
        ok: true, resources: { memory: { totalBytes: 1000, availableBytes: 500 } }
    }, 'NORMAL', 9005, {
        appId: 'Arn0Lnchr0.Launcher', wrtService: true, cpuReady: true
    });
    const snapshot = await SystemInfo.snapshot({ includeVetro: true });
    assert.deepEqual(launches, []);
    assert.deepEqual(events, ['wrt-start:Arn0Lnchr0.svc', 'request', 'request']);
    assert.ok(logs.includes('Companion: starting Arn0Lnchr0.svc with wrt:service'));
    assert.ok(logs.includes('Companion: /cpu answered on 8123'));
    assert.deepEqual(requests.map(request => request.url), [
        'http://127.0.0.1:8123/cpu', 'http://127.0.0.1:8123/resources?port=9005'
    ]);
    assert.equal(snapshot.vetroResources.memory.totalBytes, 1000);
});

test('a synchronous wrt:service failure falls back to the legacy launcher', async () => {
    const { SystemInfo, launches, events, logs } = loadSystemInfo({
        ok: true, resources: { memory: { totalBytes: 1000, availableBytes: 500 } }
    }, 'NORMAL', 0, {
        appId: 'Arn0Lnchr0.Launcher', wrtService: true, wrtStartError: true, cpuReady: true
    });
    const snapshot = await SystemInfo.snapshot({ includeVetro: true });
    assert.deepEqual(launches, ['Arn0Lnchr0.svc']);
    assert.deepEqual(events, ['wrt-start:Arn0Lnchr0.svc', 'launch', 'request', 'request']);
    assert.ok(logs.includes('Companion: launching Arn0Lnchr0.svc with application.launch (fallback)'));
    assert.equal(snapshot.vetroResources.memory.totalBytes, 1000);
});

test('bridge connection retries preserve the custom port while the service starts', async () => {
    const { SystemInfo, requests, launches } = loadSystemInfo({
        ok: true, resources: { memory: { totalBytes: 1000, availableBytes: 500 } }
    }, 'NORMAL', 9100, { appId: 'Arn0Lnchr0.Launcher', connectionFailures: 2 });
    const snapshot = await SystemInfo.snapshot({ includeVetro: true, forceVetro: true });
    assert.equal(snapshot.vetroMemory.availableBytes, 500);
    assert.deepEqual(launches, ['Arn0Lnchr0.svc']);
    assert.equal(requests.length, 3);
    assert.ok(requests.every(request => request.url === 'http://127.0.0.1:8123/resources?port=9100&force=1'));
});

test('missing installed service is reported instead of silently appearing as TV resources', async () => {
    const { SystemInfo, logs } = loadSystemInfo(null, 'NORMAL', 9005,
        { appId: 'Arn0Lnchr0.Launcher', launchError: 'NotFoundError' });
    const snapshot = await SystemInfo.snapshot({ includeVetro: true });
    assert.equal(snapshot.vetroResources, null);
    assert.equal(snapshot.vetroError, 'service-start-notfounderror');
    assert.ok(logs.includes('Vetro RAM bridge: service-start-notfounderror'));
});

test('an already reachable bridge still works if the launch API rejects the request', async () => {
    const { SystemInfo } = loadSystemInfo({
        ok: true, resources: { memory: { totalBytes: 1000, availableBytes: 500 } }
    }, 'NORMAL', 0, { appId: 'Arn0Lnchr0.Launcher', launchError: 'UnknownError' });
    const snapshot = await SystemInfo.snapshot({ includeVetro: true });
    assert.equal(snapshot.vetroMemory.availableBytes, 500);
    assert.equal(snapshot.vetroError, null);
});

test('a missing launch callback does not leave resource sampling pending forever', async () => {
    const { SystemInfo } = loadSystemInfo(null, 'NORMAL', 0,
        { appId: 'Arn0Lnchr0.Launcher', launchTimeout: true });
    const snapshot = await SystemInfo.snapshot({ includeVetro: true });
    assert.equal(snapshot.vetroError, 'service-start-timeout');
});

test('legacy/default snapshots do not launch the service or make bridge requests', async () => {
    const { SystemInfo, launches, requests } = loadSystemInfo(null, 'NORMAL', 0,
        { appId: 'Arn0Lnchr0.Launcher' });
    const snapshot = await SystemInfo.snapshot();
    assert.deepEqual(launches, []);
    assert.deepEqual(requests, []);
    assert.equal(snapshot.vetroError, null);
});

test('Home requests all-core CPU without invoking the Vetro resource endpoint', async () => {
    const { SystemInfo, requests, launches } = loadSystemInfo({
        ok: true, source: 'all-cores', load: 0.125, coreCount: 4,
        memory: { ok: true, value: { totalBytes: 2048, availableBytes: 768, status: 'WARNING' } },
        storage: { ok: true, value: { totalBytes: 8192, availableBytes: 3072, usedPercent: 63, mount: '/opt' } },
        temperature: { ok: true, value: [{ name: 'SoC', temperatureC: 64 }] }
    }, 'NORMAL', 0, { appId: 'Arn0Lnchr0.Launcher' });
    const snap = await SystemInfo.snapshot({ includeCpuTotal: true });
    assert.equal(snap.cpu.value.load, 0.125);
    assert.equal(snap.cpu.value.coreCount, 4);
    assert.equal(snap.cpu.value.source, 'all-cores');
    assert.equal(snap.memory.value.status, 'WARNING', 'Home should prefer companion memory over Tizen');
    assert.equal(snap.memory.value.availableBytes, 768);
    assert.equal(snap.storage.value.units[0].capacity, 8192, 'Home should prefer companion storage over Tizen');
    assert.equal(snap.storage.value.units[0].availableCapacity, 3072);
    assert.equal(snap.cpu.value.temperatureC, 64);
    assert.equal(snap.memorySource, 'companion');
    assert.equal(snap.storageSource, 'companion');
    assert.equal(snap.vetroResources, null);
    assert.deepEqual(requests.map(request => request.url), ['http://127.0.0.1:8123/cpu']);
    assert.deepEqual(launches, []);
});

test('Lab Home companion stats probe reports CPU, RAM and storage from the local service', async () => {
    const { SystemInfo, requests, logs } = loadSystemInfo({
        ok: true, source: 'all-cores', load: 0.375, coreCount: 4,
        memory: { ok: true, value: { totalBytes: 4096, availableBytes: 2048, status: 'NORMAL' } },
        storage: { ok: true, value: { totalBytes: 16384, availableBytes: 8192, usedPercent: 50, mount: '/opt' } }
    });
    assert.deepEqual(Array.from(SystemInfo.actions(), item => item.label), [
        'Home companion stats probe', 'Companion process visibility probe'
    ]);
    const action = SystemInfo.actions()[0];
    await action.run();
    assert.deepEqual(requests.map(request => request.url), ['http://127.0.0.1:8123/cpu']);
    assert.ok(logs.includes('  CPU -> load=0.375, cores=4'));
    assert.ok(logs.includes('  RAM -> available=2.0 KB / 4.0 KB'));
    assert.ok(logs.includes('  Storage -> free=8.0 KB / 16.0 KB (/opt)'));
});

test('Lab process visibility probe reports readable process counters and top RSS names', async () => {
    const { SystemInfo, requests, logs } = loadSystemInfo(null, 'NORMAL', 0, {
        processProbePayload: { ok: true, value: {
            serviceUid: 5001,
            selfCpuCountersReadable: true,
            selfMemoryReadable: true,
            otherProcessesVisible: 12,
            checkedOtherProcesses: 12,
            otherCpuCountersReadable: 8,
            otherMemoryReadable: 5,
            scanLimited: false,
            cpuIntervalAvailable: true,
            topByRss: [{ name: 'video-player', rssBytes: 40 * 1024 * 1024, cpuPercent: 3.2 }],
            appIdMapping: 'not checked; process names only'
        } }
    });
    const action = SystemInfo.actions().find(item => item.label === 'Companion process visibility probe');
    assert.ok(action);
    await action.run();
    assert.deepEqual(requests.map(request => request.url), ['http://127.0.0.1:8123/process-probe']);
    assert.ok(logs.includes('  other processes -> 12 visible; checked 12; CPU counters 8; RAM status 5'));
    assert.ok(logs.includes('  top RSS process -> video-player: 40.0 MB, CPU 3.2%'));
    assert.ok(logs.includes('  app IDs not inspected; only process names and RSS are read'));
});

test('optional Vetro process rankings use the configured port without changing local system readings', async () => {
    const processData = {
        totalMemoryBytes: 4096,
        processes: [{ name: 'video-player', appId: 'Samsung.Video', rssBytes: 1024, cpuPercent: 12.5 }]
    };
    const { SystemInfo, requests } = loadSystemInfo(null, 'NORMAL', 9100, {
        vetroProcessPayload: { ok: true, value: processData }
    });
    const result = await SystemInfo.processVisibility('vetro');
    assert.equal(result.source, 'vetro');
    assert.deepEqual(JSON.parse(JSON.stringify(result.value.value)), processData);
    assert.deepEqual(requests.map(request => request.url), [
        'http://127.0.0.1:8123/vetro-processes?port=9100'
    ]);
});

test('optional Vetro process failure falls back to the local process scan', async () => {
    const localProcesses = { ok: true, value: { topByRss: [{ name: 'player', rssBytes: 100 }] } };
    const { SystemInfo, requests } = loadSystemInfo(null, 'NORMAL', 0, {
        vetroProcessPayload: { ok: false, reason: 'vetro-not-found' },
        processProbePayload: localProcesses
    });
    const result = await SystemInfo.processVisibility('vetro');
    assert.equal(result.source, 'local-fallback');
    assert.equal(result.vetroError, 'vetro-not-found');
    assert.deepEqual(JSON.parse(JSON.stringify(result.value.value)), localProcesses.value);
    assert.deepEqual(requests.map(request => request.url), [
        'http://127.0.0.1:8123/vetro-processes',
        'http://127.0.0.1:8123/process-probe'
    ]);
});

test('Vetro connection check uses the central port and never contacts Vetro while disabled', async () => {
    const active = loadSystemInfo(null, 'NORMAL', 9100, {
        vetroStatusPayload: { ok: true, state: 'unknown', version: '0.1.2' }
    });
    const status = await active.SystemInfo.vetroStatus();
    assert.deepEqual(JSON.parse(JSON.stringify(status)), {
        ok: true, value: { ok: true, state: 'unknown', version: '0.1.2' }
    });
    assert.deepEqual(active.requests.map(request => request.url), [
        'http://127.0.0.1:8123/vetro-status?port=9100'
    ]);

    const disabled = loadSystemInfo(null, 'NORMAL', 0, { vetroEnabled: false });
    assert.deepEqual(JSON.parse(JSON.stringify(await disabled.SystemInfo.vetroStatus())), { ok: false, reason: 'vetro-disabled' });
    assert.deepEqual(disabled.requests, []);
});

test('disabled Vetro rankings silently use the local process scan without making Vetro requests', async () => {
    const localProcesses = { ok: true, value: { topByRss: [{ name: 'player', rssBytes: 100 }] } };
    const f = loadSystemInfo(null, 'NORMAL', 0, { vetroEnabled: false, processProbePayload: localProcesses });
    const result = await f.SystemInfo.processVisibility('vetro');
    assert.equal(result.source, 'local-fallback');
    assert.equal(result.vetroError, 'vetro-disabled');
    assert.deepEqual(f.requests.map(request => request.url), ['http://127.0.0.1:8123/process-probe']);
});

test('Lab companion stats probe reports a failed /cpu request', async () => {
    const { SystemInfo, logs } = loadSystemInfo(null, 'NORMAL', 0, { requestTimeout: true });
    const action = SystemInfo.actions().find(item => item.label === 'Home companion stats probe');
    await action.run();
    assert.ok(logs.includes('  CPU unavailable -> cpu-service-timeout'));
    assert.ok(logs.includes('  RAM unavailable from companion'));
    assert.ok(logs.includes('  Storage unavailable from companion'));
});
test('Lab keeps only companion and platform support probes', () => {
    const start = homeSource.indexOf('function renderLab()');
    const end = homeSource.indexOf('function paintLabLog()', start);
    const lab = homeSource.slice(start, end);
    assert.match(lab, /PlatformProbe\.actions\(\)/);
    assert.match(lab, /SystemInfo\.actions\(\)/);
    assert.doesNotMatch(lab, /Sound\.actions|Weather\.actions|RenderProbe\.actions|Screensaver\.actions|ScreenOff\.actions|Music\.actions|Subsonic\.actions|LiveWallpaper\.actions/);
});

test('Home CPU waits for a valid counter interval on the first request', async () => {
    const { SystemInfo, requests } = loadSystemInfo({
        ok: true, source: 'all-cores', load: 0.5, coreCount: 4
    }, 'NORMAL', 0, { warmups: 1 });
    const snap = await SystemInfo.snapshot({ includeCpuTotal: true });
    assert.equal(snap.cpu.value.load, 0.5);
    assert.equal(requests.length, 2);
});

test('Home CPU coalesces overlapping requests and throttles service restarts', async () => {
    const { SystemInfo, requests, launches } = loadSystemInfo(null, 'NORMAL', 0,
        { appId: 'Arn0Lnchr0.Launcher' });
    const [a, b] = await Promise.all([
        SystemInfo.snapshot({ includeCpuTotal: true }), SystemInfo.snapshot({ includeCpuTotal: true })
    ]);
    assert.equal(a.cpu.ok, false);
    assert.equal(b.cpu.ok, false);
    assert.deepEqual(launches, ['Arn0Lnchr0.svc']);
    assert.equal(requests.length, 2);
    await SystemInfo.snapshot({ includeCpuTotal: true });
    assert.equal(launches.length, 1);
});

test('Home starts its own lightweight CPU service when it is not already reachable', async () => {
    const { SystemInfo, launches, requests } = loadSystemInfo({
        ok: true, source: 'all-cores', load: 0.25, coreCount: 4
    }, 'NORMAL', 0, { appId: 'Arn0Lnchr5.MemoryProbe', connectionFailures: 1 });
    const snap = await SystemInfo.snapshot({ includeCpuTotal: true });
    assert.equal(snap.cpu.value.load, 0.25);
    assert.deepEqual(launches, ['Arn0Lnchr5.svc']);
    assert.ok(requests.every(request => request.url === 'http://127.0.0.1:8123/cpu'));
});

test('Home retries with the packaged service after an old upgrade-time service returns 404 for /cpu', async () => {
    const { SystemInfo, requests, launches } = loadSystemInfo({
        ok: true, source: 'all-cores', load: 0.375, coreCount: 4
    }, 'NORMAL', 0, { appId: 'Arn0Lnchr0.Launcher', httpFailures: 1 });
    const snap = await SystemInfo.snapshot({ includeCpuTotal: true });
    assert.equal(snap.cpu.value.load, 0.375);
    assert.deepEqual(launches, ['Arn0Lnchr0.svc']);
    assert.equal(requests.length, 2, 'retry /cpu after asking Tizen to launch the current packaged service');
});

test('Home reports when relaunching cannot replace a stale service after an update', async () => {
    const { SystemInfo, requests, launches, logs } = loadSystemInfo({
        ok: true, source: 'all-cores', load: 0.375, coreCount: 4
    }, 'NORMAL', 0, { appId: 'Arn0Lnchr0.Launcher', httpFailures: 2 });
    const snap = await SystemInfo.snapshot({ includeCpuTotal: true });
    assert.equal(snap.cpu.error, 'cpu-service-stale');
    assert.equal(launches.length, 1, 'recovery launch is throttled');
    assert.equal(requests.length, 2);
    assert.ok(logs.some((line) => /Home CPU: old resource service still running after update/.test(line)));
});

test('Home CPU never disguises unavailable or invalid aggregate readings as Tizen CPU load', async () => {
    for (const payload of [
        { ok: false, reason: 'cpu-unavailable' },
        { ok: true, source: 'all-cores', load: 25, coreCount: 4 },
        { ok: true, source: 'all-cores', load: 0.25, coreCount: 0 },
        { ok: true, source: 'single-core', load: 0.25, coreCount: 4 }
    ]) {
        const snap = await loadSystemInfo(payload).SystemInfo.snapshot({ includeCpuTotal: true });
        assert.equal(snap.cpu.ok, false);
        assert.equal(snap.cpu.value, undefined);
        assert.equal(snap.memory.value.status, 'NORMAL');
    }
});

test('browser preview uses its explicit fake CPU reading without network or service launches', async () => {
    const { SystemInfo, requests, launches } = loadSystemInfo(null, 'NORMAL', 0, { preview: true });
    const snap = await SystemInfo.snapshot({ includeCpuTotal: true });
    assert.equal(snap.cpu.value.load, 0.25);
    assert.deepEqual(requests, []);
    assert.deepEqual(launches, []);
});

test('bridge request timeouts and Vetro discovery failures remain distinguishable', async () => {
    const timedOut = await loadSystemInfo(null, 'NORMAL', 0, { requestTimeout: true })
        .SystemInfo.snapshot({ includeVetro: true });
    assert.equal(timedOut.vetroError, 'local-service-timeout');
    const discovery = await loadSystemInfo({ ok: false, reason: 'discovery-timeout' })
        .SystemInfo.snapshot({ includeVetro: true });
    assert.equal(discovery.vetroError, 'discovery-timeout');
});
