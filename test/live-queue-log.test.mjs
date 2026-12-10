import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/live-queue.js', import.meta.url), 'utf8');
function functionSource(name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n    }', start) + '\n    }'.length);
}

function setup(keys, fetchOne) {
    const logs = [];
    const ctx = vm.createContext({
        streamKeys: () => keys,
        nextSlotStart: () => 0,
        LiveState: { generation: 1, stream: { sourceIndex: 0 } },
        freshInQueue: () => 0,
        sourceQueue: () => ({ buf: [] }),
        IMMICH_SOURCE_MS: 1, IMMICH_SOURCE_MS_WARM: 1, SOURCE_MS: 1, SOURCE_MS_WARM: 1,
        DevLog: { log: m => logs.push(m) },
        withTimeout: promise => promise,
        fetchOne,
        LiveHistory: { isFailed: () => false, isExcluded: () => false },
        isDuplicate: () => false, rememberPick: () => {}, markSeen: () => {}
    });
    for (const name of ['noUnseen', 'advanceOne']) vm.runInContext(functionSource(name), ctx);
    return { advance: reuse => ctx.advanceOne(1, reuse), logs };
}

test('a source with no unseen photos is logged as exactly that, not as a failure', async () => {
    const f = setup(['bing'], () => Promise.reject(new Error('empty bing')));
    await assert.rejects(f.advance(false), /no unseen photos left/);
    assert.deepEqual([...f.logs.filter(l => !/: plan /.test(l))],
        ['Live wallpaper: bing has no unseen photos left', 'Live wallpaper: bing has no unseen photos left']);
    assert.equal(f.logs.some(l => /skip|failed/.test(l)), false);
});

test('a real error is still reported as a skip, and all-failed keeps its meaning', async () => {
    const f = setup(['bing'], () => Promise.reject(new Error('timeout')));
    await assert.rejects(f.advance(false), /all sources failed/);
    assert.ok(f.logs.includes('Live wallpaper: skip bing: timeout'));
});

test('one real failure among exhausted sources still counts as a failure', async () => {
    const f = setup(['bing', 'nasa'], name => (name === 'bing'
        ? Promise.reject(new Error('empty bing')) : Promise.reject(new Error('HTTP 500'))));
    await assert.rejects(f.advance(false), /all sources failed/);
    assert.ok(f.logs.includes('Live wallpaper: bing has no unseen photos left'));
    assert.ok(f.logs.includes('Live wallpaper: skip nasa: HTTP 500'));
});

test('the fetch failure "empty Bing" (no day window at all) is not mistaken for running out', async () => {
    const f = setup(['bing'], () => Promise.reject(new Error('empty Bing')));
    await assert.rejects(f.advance(false), /all sources failed/);
    assert.ok(f.logs.includes('Live wallpaper: skip bing: empty Bing'));
});

test('saved photos running out and a found photo behave as before', async () => {
    const photos = setup(['photos'], () => Promise.reject(new Error('all saved photos planned')));
    await assert.rejects(photos.advance(false), /all saved photos planned/);
    assert.ok(photos.logs.includes('Live wallpaper: photos has no unseen photos left'));

    const ok = setup(['bing'], () => Promise.resolve({ key: 'bing:1', source: 'bing' }));
    assert.equal((await ok.advance(false)).key, 'bing:1');
});
