import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import http from 'node:http';

const require = createRequire(import.meta.url);
const { parseStat, createSampler } = require('../src/service/cpu-total.js');

function stat(user, idle, { cores = 4, iowait = 0, guest = 0 } = {}) {
    return `cpu ${user} 0 0 ${idle} ${iowait} 0 0 0 ${guest} 0\n` +
        Array.from({ length: cores }, (_, i) => `cpu${i} 1 0 0 1 0 0 0 0 0 0`).join('\n');
}

function fixture() {
    let now = 1000;
    let text = stat(100, 300);
    const sample = createSampler(() => text, () => now);
    return { sample, set(value, time) { text = value; now = time; } };
}

test('aggregate CPU reports one fully busy core out of four as 25%, not 100%', () => {
    const f = fixture();
    assert.equal(f.sample().reason, 'warming-up');
    f.set(stat(200, 600), 6000);
    assert.deepEqual(f.sample(), { ok: true, load: 0.25, coreCount: 4, windowMs: 5000, source: 'all-cores' });
});

test('CPU sampler reads the aggregate line, not CPU2 or an average of absolute counters', () => {
    const text = stat(10, 90).replace('cpu2 1 0 0 1', 'cpu2 100 0 0 0');
    assert.deepEqual(parseStat(text), { total: 100, idle: 90, coreCount: 4 });
});

test('all-core CPU includes I/O wait with idle and does not double-count guest time', () => {
    assert.deepEqual(parseStat(stat(100, 200, { iowait: 100, guest: 50 })),
        { total: 400, idle: 300, coreCount: 4 });
});

test('aggregate CPU handles all cores idle and all cores busy', () => {
    const f = fixture();
    f.sample();
    f.set(stat(100, 700), 6000);
    assert.equal(f.sample().load, 0);
    f.set(stat(500, 700), 11000);
    assert.equal(f.sample().load, 1);
});

test('CPU sampler resets safely after counter resets, CPU hotplug, or clock rollback', () => {
    const f = fixture();
    f.sample();
    f.set(stat(10, 30), 6000);
    assert.equal(f.sample().reason, 'warming-up');
    f.set(stat(20, 40, { cores: 2 }), 11000);
    assert.equal(f.sample().reason, 'warming-up');
    f.set(stat(30, 50, { cores: 2 }), 10000);
    assert.equal(f.sample().reason, 'warming-up');
});

test('CPU sampler caches rapid requests without a polling timer', () => {
    let reads = 0;
    let now = 1000;
    const sample = createSampler(() => { reads++; return stat(reads * 100, reads * 300); }, () => now);
    sample();
    sample();
    assert.equal(reads, 1);
    now = 6000;
    const value = sample();
    sample();
    assert.equal(reads, 2);
    assert.equal(value.load, 0.25);
});

test('unsupported/invalid CPU counters return unavailable rather than a guessed percentage', () => {
    for (const text of ['', 'cpu 1 2 3\ncpu0 0', stat(-1, 100), stat(NaN, 100)]) {
        assert.equal(parseStat(text), null);
    }
    assert.deepEqual(createSampler(() => { throw new Error('denied'); })(),
        { ok: false, reason: 'cpu-unavailable' });
});

test('local /cpu endpoint samples total CPU without triggering Vetro requests', async t => {
    let vetroRequests = 0;
    const source = readFileSync(new URL('../src/service/main.js', import.meta.url), 'utf8')
        .replace('var PORT = 8123;', 'var PORT = 0;');
    const context = {
        console,
        require(name) {
            if (name === './vetro-memory.js') return { request() { vetroRequests++; } };
            if (name === './cpu-total.js') return { createSampler: () => () => ({ ok: true, load: 0.25, coreCount: 4 }) };
            return require(name);
        }
    };
    vm.runInNewContext(source, context);
    await once(context.server, 'listening');
    t.after(() => new Promise(resolve => { context.server.close(resolve); context.server.closeAllConnections(); }));
    const base = `http://127.0.0.1:${context.server.address().port}`;
    const response = await fetch(base + '/cpu');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).load, 0.25);
    assert.equal(vetroRequests, 0);
    const refused = await fetch(base + '/cpu', { headers: { Origin: 'https://example.com' } });
    assert.equal(refused.status, 403);
    const foreignHost = await new Promise((resolve, reject) => {
        http.get(base + '/cpu', { headers: { Host: '192.168.1.6' } }, res => { res.resume(); resolve(res.statusCode); })
            .on('error', reject);
    });
    assert.equal(foreignHost, 403);
});
