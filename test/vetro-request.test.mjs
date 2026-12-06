import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/service/vetro-memory.js', import.meta.url), 'utf8');

test('Vetro discovery has a total deadline even with many local interfaces', () => {
    let now = 0;
    let nextTimer = 0;
    let aborted = 0;
    const timers = new Map();
    const attempts = [];
    const interfaces = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [
        'eth' + index, [{ address: '192.168.1.' + (index + 10), family: 'IPv4', internal: false }]
    ]));
    const context = {
        module: { exports: {} },
        require(name) {
            if (name === 'os') return { networkInterfaces: () => interfaces };
            if (name === 'http') return {
                get(options) {
                    attempts.push(options);
                    return { abort() { aborted++; }, on() {} };
                }
            };
            throw new Error('Unexpected module: ' + name);
        },
        setTimeout(callback, delay) {
            const id = ++nextTimer;
            timers.set(id, { callback, at: now + delay });
            return id;
        },
        clearTimeout(id) { timers.delete(id); }
    };
    vm.runInNewContext(source, context);
    const results = [];
    context.module.exports.request((value, reason) => results.push({ value, reason }), 9100, true);
    while (timers.size) {
        const [id, timer] = Array.from(timers).sort((a, b) => a[1].at - b[1].at)[0];
        timers.delete(id);
        now = timer.at;
        timer.callback();
    }
    assert.deepEqual(results, [{ value: null, reason: 'discovery-timeout' }]);
    assert.equal(now, context.module.exports.DISCOVERY_TIMEOUT_MS);
    assert.ok(attempts.length > 1);
    assert.ok(attempts.length < 44);
    assert.ok(attempts.every(options => options.port === 9100));
    assert.equal(aborted, attempts.length);
});
