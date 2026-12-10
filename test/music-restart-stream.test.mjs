import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/music.js', import.meta.url), 'utf8');
function fn(name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n    }\n', start) + 7);
}

function setup({ healing = false, want = true, radio = true, station = { id: 's', urls: ['https://a', 'https://b'] } } = {}) {
    const calls = [];
    const logs = [];
    const ctx = vm.createContext({
        healing, radioMirror: 1, radioPlayGen: 7, lastProgressAt: 0,
        wantPlaying: () => want, isRadio: () => radio,
        prefs: () => ({ radioId: 's' }), findStation: () => station, urlsFor: st => (st ? st.urls : []),
        playRadioUrl: (...args) => calls.push(args),
        DevLog: { log: m => logs.push(m) }, Date: { now: () => 1234 }
    });
    vm.runInContext(fn('restartStream'), ctx);
    return { ctx, calls, logs };
}

test('restartStream plays the current mirror again, now, without using up the stall watchdog\'s soft restart', () => {
    const f = setup();
    assert.equal(f.ctx.restartStream('keep-awake clip started'), true);
    assert.deepEqual(f.calls[0].slice(1), ['https://b', false, 7]);
    assert.equal(f.ctx.lastProgressAt, 1234, 'the watchdog starts its 14 s count again from now');
    assert.match(f.logs[0], /Music: restarting the stream \(keep-awake clip started\)/);
    assert.doesNotMatch(fn('restartStream'), /softRestartUsed/);
});

test('restartStream does nothing when nothing is playing, it is not radio, a heal is running, or no stream is known', () => {
    for (const opts of [{ want: false }, { radio: false }, { healing: true }, { station: null }, { station: { id: 's', urls: [] } }]) {
        const f = setup(opts);
        assert.equal(f.ctx.restartStream('x'), false, JSON.stringify(opts));
        assert.equal(f.calls.length, 0);
    }
});

test('it is exported on Music', () => {
    assert.match(source, /kick: kick,\s*restartStream: restartStream,/);
});
