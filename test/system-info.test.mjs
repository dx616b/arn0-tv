import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const { parseMonitor } = require('../src/service/vetro-memory.js');
const systemInfoSource = readFileSync(new URL('../src/js/system-info.js', import.meta.url), 'utf8');

function loadSystemInfo(vetroPayload, memoryStatus = 'NORMAL') {
    const requests = [];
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
    const window = { tizen };
    vm.runInNewContext(systemInfoSource, {
        window,
        tizen,
        XMLHttpRequest: FakeXHR,
        DevLog: { errorText: (error) => String(error) }
    });
    return { SystemInfo: window.SystemInfo, requests };
}

test('Vetro monitor parser returns only validated total and available RAM', () => {
    const parsed = parseMonitor(JSON.stringify({
        memory: { totalBytes: 4 * 1024 ** 3, availableBytes: 1024 ** 3, freeBytes: 512 },
        processes: [{ name: 'not forwarded' }]
    }));
    assert.equal(parsed.totalBytes, 4 * 1024 ** 3);
    assert.equal(parsed.availableBytes, 1024 ** 3);
    assert.equal(Object.keys(parsed).length, 2);
});

test('Vetro monitor parser rejects missing or impossible RAM counters', () => {
    assert.equal(parseMonitor('not json'), null);
    assert.equal(parseMonitor(JSON.stringify({ memory: { totalBytes: 0, availableBytes: 0 } })), null);
    assert.equal(parseMonitor(JSON.stringify({ memory: { totalBytes: 100, availableBytes: 101 } })), null);
});

test('system snapshot uses Vetro RAM figures when the local bridge responds', async () => {
    const { SystemInfo, requests } = loadSystemInfo({
        ok: true,
        memory: { totalBytes: 4 * 1024 ** 3, availableBytes: 1024 ** 3 }
    });
    const snapshot = await SystemInfo.snapshot();
    assert.equal(snapshot.vetroMemory.totalBytes, 4 * 1024 ** 3);
    assert.equal(snapshot.vetroMemory.availableBytes, 1024 ** 3);
    assert.equal(snapshot.vetroMemory.usedBytes, 3 * 1024 ** 3);
    assert.equal(requests[0].method, 'GET');
    assert.equal(requests[0].url, 'http://127.0.0.1:8123/memory');
});

test('system snapshot keeps the TV memory status when Vetro is unavailable', async () => {
    const { SystemInfo } = loadSystemInfo(null, 'WARNING');
    const snapshot = await SystemInfo.snapshot();
    assert.equal(snapshot.vetroMemory, null);
    assert.equal(snapshot.memory.value.status, 'WARNING');
});
