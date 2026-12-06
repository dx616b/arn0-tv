import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const { parseMonitor, normalizePort, hostCandidates, endpointCandidates } = require('../src/service/vetro-memory.js');
const systemInfoSource = readFileSync(new URL('../src/js/system-info.js', import.meta.url), 'utf8');

function loadSystemInfo(vetroPayload, memoryStatus = 'NORMAL', vetroPort = 0) {
    const requests = [];
    const logs = [];
    function FakeXHR() {
        this.status = 0;
        this.responseText = '';
    }
    FakeXHR.prototype.open = function (method, url) {
        requests.push({ method, url });
    };
    FakeXHR.prototype.send = function () {
        if (vetroPayload === null) {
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
    const Prefs = { get: () => ({ appearance: { vetroPort } }) };
    const window = { tizen, Prefs };
    vm.runInNewContext(systemInfoSource, {
        window,
        tizen,
        Prefs,
        XMLHttpRequest: FakeXHR,
        DevLog: { errorText: (error) => String(error), log: (message) => logs.push(message) }
    });
    return { SystemInfo: window.SystemInfo, requests, logs };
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
});
