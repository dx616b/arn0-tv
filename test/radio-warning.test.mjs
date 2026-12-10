import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/music.js', import.meta.url), 'utf8');
function functionSource(name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    return source.slice(start, end);
}
function setup(store = new Map()) {
    let now = 100000000;
    const ctx = vm.createContext({
        radioFailures: null, RADIO_FAILURE_KEY: 'arn0.radio.failures.v1', RADIO_FAILURE_TTL: 15 * 60000,
        Date: { now: () => now },
        localStorage: { getItem: key => store.get(key) || null, setItem: (key, value) => store.set(key, value) }
    });
    for (const name of ['failureCache', 'radioFailed', 'setRadioFailure']) vm.runInContext(functionSource(name), ctx);
    return { ctx, store, advance: ms => { now += ms; } };
}

test('radio failure signs persist briefly across reloads, expire, and clear after success', () => {
    const f = setup();
    assert.equal(f.ctx.radioFailed('rb:test'), false);
    f.ctx.setRadioFailure('rb:test', true);
    assert.equal(setup(f.store).ctx.radioFailed('rb:test'), true);
    f.advance(15 * 60000);
    assert.equal(f.ctx.radioFailed('rb:test'), false);
    f.ctx.setRadioFailure('rb:test', true);
    f.ctx.setRadioFailure('rb:test', false);
    assert.equal(f.ctx.radioFailed('rb:test'), false);
});

test('radio failure cache stays bounded and contains IDs/times only', () => {
    const f = setup();
    for (let i = 0; i < 140; i++) { f.advance(1); f.ctx.setRadioFailure('rb:station-' + i, true); }
    const entries = JSON.parse(f.store.get('arn0.radio.failures.v1'));
    assert.equal(entries.length, 128);
    assert.ok(entries.every(entry => entry.length === 2 && typeof entry[0] === 'string' && typeof entry[1] === 'number'));
    assert.equal(f.ctx.radioFailed('rb:station-0'), false);
    assert.equal(f.ctx.radioFailed('rb:station-139'), true);
});

test('successful unmarked playback does not write status storage', () => {
    const f = setup();
    f.ctx.setRadioFailure('rb:test', false);
    assert.equal(f.store.size, 0);
});
