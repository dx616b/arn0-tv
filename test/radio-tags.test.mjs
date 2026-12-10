import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/radio-browser.js', import.meta.url), 'utf8');
function setup(prefs = { music: {} }, response) {
    const requests = [];
    let saves = 0;
    const ctx = vm.createContext({ URL, Promise, Date,
        localStorage: { getItem: () => null, setItem() {} },
        Prefs: { get: () => prefs, save: () => { saves++; } },
        Http: { xhrGet: url => {
            requests.push(new URL(url));
            if (new URL(url).pathname === '/json/stats') return Promise.resolve({ stations: 67000 });
            return response ? response(new URL(url)) : Promise.resolve([]);
        } }
    });
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    return { R: ctx.RadioBrowser, prefs, requests, saves: () => saves };
}
const plain = v => JSON.parse(JSON.stringify(v));
function raw(n, tag) {
    return { stationuuid: `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`,
        name: 'Station ' + n, url_resolved: 'https://radio.example/' + n, codec: 'MP3', tags: tag, lastcheckok: 1 };
}

test('radio tag toggles allow multiple selections, Any clears, and saved choices survive reload', () => {
    const f = setup();
    assert.equal(f.R.toggleTag('jazz'), true);
    assert.equal(f.R.toggleTag('ambient'), true);
    assert.deepEqual(plain(f.R.selectedTags()), ['jazz', 'ambient']);
    assert.deepEqual(plain(setup(f.prefs).R.selectedTags()), ['jazz', 'ambient']);
    f.R.toggleTag('Jazz');
    assert.deepEqual(plain(f.R.selectedTags()), ['ambient']);
    f.R.setTags([]);
    assert.deepEqual(plain(f.R.selectedTags()), []);
    assert.ok(f.saves() > 0);
});

test('custom tags are normalized, saved, selected and removable without changing playback', () => {
    const f = setup({ music: { source: 'radio', radioId: 'somafm:groovesalad', playing: true } });
    assert.equal(f.R.addTag('  Deep   House '), true);
    assert.equal(f.R.addTag('deep house'), true);
    assert.deepEqual(plain(f.R.customTags()), ['deep house']);
    assert.deepEqual(plain(f.R.selectedTags()), ['deep house']);
    f.R.removeCustomTag('deep house');
    assert.deepEqual(plain(f.R.customTags()), []);
    assert.deepEqual(plain(f.R.selectedTags()), []);
    assert.equal(f.prefs.music.radioId, 'somafm:groovesalad');
    assert.equal(f.prefs.music.playing, true);
});

test('tag selection rejects invalid values without capping saved or selected tag counts', () => {
    const { R } = setup();
    assert.equal(R.addTag('jazz,ambient'), false);
    assert.equal(R.addTag(' '), false);
    R.setTags(['jazz', 'JAZZ', null, 3, 'ambient']);
    assert.deepEqual(plain(R.selectedTags()), ['jazz', 'ambient']);
    R.setTags(Array.from({ length: 60 }, (_, i) => 'tag' + i));
    assert.equal(R.toggleTag('another'), true);
    assert.equal(R.selectedTags().length, 61);
    for (let i = 0; i < 40; i++) assert.equal(R.addTag('custom' + i), true);
    assert.equal(R.customTags().length, 40);
    assert.equal(R.selectedTags().length, 101);
});

test('returning from a tag picker keeps the Radio panel without changing a Navidrome source', () => {
    const source = readFileSync(new URL('../src/js/settings-music.js', import.meta.url), 'utf8');
    const start = source.indexOf('    function showMusic(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    const ctx = vm.createContext({ sourcePanel: 'radio', Prefs: { get: () => ({ music: { source: 'random' } }) }, renderMusic() {} });
    vm.runInContext(source.slice(start, end), ctx);
    ctx.showMusic({ back: true });
    assert.equal(ctx.sourcePanel, 'radio');
    ctx.showMusic({});
    assert.equal(ctx.sourcePanel, 'navidrome');
});

test('removing saved custom tags also removes them from the active selection', () => {
    const f = setup();
    f.R.setTags(Array.from({ length: 8 }, (_, i) => 'tag' + i));
    assert.equal(f.R.toggleTag('tag0'), true);
    assert.equal(f.R.selectedTags().length, 7);
    assert.equal(f.R.addTag('custom'), true);
    f.R.removeCustomTag('custom');
    assert.equal(f.R.selectedTags().length, 7);
    assert.deepEqual(plain(f.R.customTags()), []);
});

test('multiple tags match ANY tag with bounded, interleaved, deduplicated pages', async () => {
    const f = setup(undefined, url => {
        const tag = url.searchParams.get('tag');
        const limit = Number(url.searchParams.get('limit'));
        const offset = Number(url.searchParams.get('offset'));
        return Promise.resolve(Array.from({ length: limit }, (_, i) => raw(
            i === 0 && !offset ? 1 : (tag === 'jazz' ? 100 : 200) + offset + i, tag)));
    });
    const first = await f.R.search({ tags: ['jazz', 'ambient'] }, 0);
    assert.equal(f.requests.length, 2);
    assert.deepEqual(f.requests.map(url => url.searchParams.get('tag')), ['jazz', 'ambient']);
    assert.ok(f.requests.every(url => url.searchParams.get('tagExact') === 'true'));
    assert.equal(f.requests.reduce((sum, url) => sum + Number(url.searchParams.get('limit')), 0), 50);
    assert.equal(first.stations.length, 49);
    assert.equal(first.hasMore, true);
    assert.equal(new Set(first.stations.map(s => s.id)).size, first.stations.length);
    const second = await f.R.search({ tags: ['jazz', 'ambient'] }, 50);
    assert.equal(second.offset, 50);
    assert.deepEqual(f.requests.slice(2).map(url => url.searchParams.get('offset')), ['25', '25']);
});

test('long tag lists rotate through bounded groups and stop when all groups are exhausted', async () => {
    const tags = Array.from({ length: 56 }, (_, i) => 'tag' + i);
    const f = setup(undefined, url => Promise.resolve([raw(Number(url.searchParams.get('tag').slice(3)) + 1, 'test')]));
    let last;
    for (let page = 0; page < 12; page++) {
        const before = f.requests.length;
        last = await f.R.search({ tags }, page * 50);
        const requests = f.requests.slice(before);
        assert.ok(requests.length <= 5);
        assert.equal(requests.reduce((sum, url) => sum + Number(url.searchParams.get('limit')), 0), 50);
        assert.ok(requests.every(url => Number(url.searchParams.get('limit')) > 0));
        if (page < 11) assert.equal(last.hasMore, true);
    }
    assert.equal(last.hasMore, false);
    assert.equal(new Set(f.requests.map(url => url.searchParams.get('tag'))).size, 56);
    assert.equal((await f.R.search({ tags }, 0)).hasMore, true, 'Back still allows navigation to known later pages');
});

test('any-tag queries use one ordinary search, and uneven mixes still request only 50 raw results', async () => {
    const f = setup();
    await f.R.search({ tags: [] });
    assert.equal(f.requests[0].searchParams.has('tag'), false);
    await f.R.search({ tags: ['jazz', 'ambient', 'rock'] });
    assert.deepEqual(f.requests.filter(url => url.pathname !== '/json/stats').slice(1)
        .map(url => Number(url.searchParams.get('limit'))), [17, 17, 16]);
});
