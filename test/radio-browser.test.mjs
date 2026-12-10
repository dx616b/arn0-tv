import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/radio-browser.js', import.meta.url), 'utf8');
const uuid = n => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const station = (n, extra = {}) => ({ stationuuid: uuid(n), name: 'Station ' + n, codec: 'MP3',
    url_resolved: `https://radio.example/${n}.mp3`, tags: 'jazz,ambient', countrycode: 'GB', lastcheckok: 1, ...extra });

function setup(response = [], storage = new Map(), health = { stations: 67000 }) {
    const requests = [];
    const ctx = vm.createContext({ URL, Promise, Date, console,
        localStorage: {
            getItem: key => storage.get(key) || null,
            setItem: (key, value) => storage.set(key, value)
        },
        Http: { xhrGet: (url, headers, text, timeout) => {
            requests.push({ url, timeout });
            if (new URL(url).pathname === '/json/stats') {
                return typeof health === 'function' ? health(url) : Promise.resolve(health);
            }
            return typeof response === 'function' ? response(url, requests.length) : Promise.resolve(response);
        } }
    });
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    return { R: ctx.RadioBrowser, requests, storage, ctx };
}
const plain = value => JSON.parse(JSON.stringify(value));

test('Radio Browser normalizes playable HTTPS MP3/AAC stations and deduplicates UUIDs', () => {
    const { R } = setup();
    const list = R.parseStations([station(1), station(1), station(2, { codec: 'AAC+', url_resolved: 'https://radio.example/aac' })]);
    assert.equal(list.length, 2);
    assert.equal(list[0].id, 'rb:' + uuid(1));
    assert.equal(list[0].credit, 'Radio Browser');
    assert.deepEqual(plain(list[0].urls), ['https://radio.example/1.mp3']);
    assert.equal(list[1].codec, 'AAC+');
});

test('directory excludes broken, HTTP-only, HLS, unsupported-codec and malformed stations', () => {
    const { R } = setup();
    assert.equal(R.parseStations([
        station(1, { lastcheckok: 0 }), station(2, { codec: 'OGG' }), station(3, { hls: 1 }),
        station(4, { url_resolved: 'http://radio.example/live' }), station(5, { stationuuid: 'bad' }),
        station(6, { url_resolved: 'javascript:alert(1)' }), station(7, { name: '' }),
        station(8, { url_resolved: 'https://radio.example/live.m3u8' })
    ]).length, 0);
    assert.equal(R.streamUrl('https://user:password@radio.example/live'), null);
    assert.equal(R.savedStation({ id: 123, title: 'Bad', urls: [] }), null);
    assert.equal(R.parseStations([station(1, { lastcheckok: '0' })]).length, 0);
});

test('directory searches are bounded, encoded, and require HTTPS/healthy stations', async () => {
    const { R, requests } = setup([station(1)]);
    const page = await R.search({ name: 'jazz & soul', country: 'GB', tag: 'ambient' }, 50);
    assert.equal(page.stations.length, 1);
    const url = new URL(requests[0].url);
    assert.equal(url.searchParams.get('name'), 'jazz & soul');
    assert.equal(url.searchParams.get('limit'), '50');
    assert.equal(url.searchParams.get('offset'), '50');
    assert.equal(url.searchParams.get('is_https'), 'true');
    assert.equal(url.searchParams.get('hidebroken'), 'true');
    assert.equal(url.searchParams.get('tag'), 'ambient');
    assert.equal(url.searchParams.get('tagExact'), 'true');
    assert.equal(requests[0].timeout, 7000);
});

test('Radio Browser fails over mirrors and coalesces/cache-reuses identical requests', async () => {
    const { R, requests } = setup((url, n) => n === 1 ? Promise.reject(new Error('offline')) : Promise.resolve([station(1)]));
    const [a, b] = await Promise.all([R.search({}), R.search({})]);
    assert.equal(a.stations.length, 1);
    assert.equal(b.stations.length, 1);
    assert.equal(requests.length, 2);
    assert.notEqual(new URL(requests[0].url).hostname, new URL(requests[1].url).hostname);
    await R.search({});
    assert.equal(requests.length, 2);
});

test('invalid API response shapes trigger mirror failover rather than an empty success', async () => {
    const { R, requests } = setup((url, n) => Promise.resolve(n < 3 ? { error: 'unavailable' } : [station(1)]));
    const page = await R.search({});
    assert.equal(page.stations.length, 1);
    assert.equal(requests.length, 3);
});

test('compatible empty pages preserve pagination when raw results fill a page', async () => {
    const { R } = setup(Array.from({ length: 50 }, (_, n) => station(n, { codec: 'OGG' })));
    const page = await R.search({});
    assert.equal(page.stations.length, 0);
    assert.equal(page.hasMore, true);
    const cached = await R.search({});
    assert.equal(cached.hasMore, true);
});

test('storage errors do not stop browsing or selected station use', async () => {
    const { R, ctx } = setup([station(1)]);
    ctx.localStorage.getItem = () => { throw new Error('denied'); };
    ctx.localStorage.setItem = () => { throw new Error('full'); };
    const page = await R.search({});
    assert.equal(page.stations.length, 1);
    assert.equal(R.current().length, 1);
});

test('TV regression: a failed mirror followed by an empty-catalogue mirror reaches a populated mirror', async () => {
    const { R, requests } = setup(url => {
        const host = new URL(url).hostname;
        if (host.startsWith('de1.')) return Promise.reject(new Error('HTTP 503'));
        return Promise.resolve(host.startsWith('fi1.') ? [] : [station(1)]);
    }, new Map(), () => Promise.resolve({ stations: 0 }));
    const page = await R.search({});
    assert.equal(page.stations.length, 1);
    assert.deepEqual(requests.map(request => new URL(request.url).pathname), [
        '/json/stations/search', '/json/stations/search', '/json/stats', '/json/stations/search'
    ]);
    assert.ok(new URL(requests.at(-1).url).hostname.startsWith('de2.'));
});

test('genuine empty searches remain valid when the mirror has a populated catalogue', async () => {
    const { R, requests } = setup([]);
    const page = await R.search({ name: 'no matches' });
    assert.equal(page.stations.length, 0);
    assert.equal(page.hasMore, false);
    assert.equal(requests.filter(request => request.url.endsWith('/json/stats')).length, 1);
    await R.search({ name: 'no matches' });
    assert.equal(requests.length, 2, 'empty page from a healthy mirror is cached normally');
});

test('empty catalogues across all mirrors are errors, never cached as a successful empty directory', async () => {
    const { R, requests } = setup([], new Map(), { stations: 0 });
    R.remember([{ id: 'rb:' + uuid(1), title: 'Saved', urls: ['https://radio.example/live'] }]);
    await assert.rejects(() => R.search({}), /empty-catalogue/);
    const first = requests.length;
    await assert.rejects(() => R.search({}), /empty-catalogue/);
    assert.equal(first, 6);
    assert.equal(requests.length, first + 3, 'short-lived health results are reused, not the failed page');
    assert.equal(R.current()[0].title, 'Saved');
});

test('parallel empty tag queries share one server-health request', async () => {
    const { R, requests } = setup([]);
    await R.search({ tags: ['jazz', 'ambient', 'chillout'] });
    assert.equal(requests.filter(request => request.url.endsWith('/json/stats')).length, 1);
});

test('directory failures are finite and leave the offline station cache intact', async () => {
    const { R, requests } = setup(() => Promise.reject(new Error('offline')));
    R.remember([{ id: 'rb:' + uuid(1), title: 'Saved', urls: ['https://radio.example/live'] }]);
    await assert.rejects(() => R.search({ name: 'missing' }));
    assert.equal(requests.length, 3);
    assert.equal(R.current()[0].title, 'Saved');
});

test('station cache is bounded and reloads with URL validation', () => {
    const { R, storage } = setup();
    R.remember(Array.from({ length: 240 }, (_, n) => ({ id: 'rb:' + uuid(n), title: 'Station ' + n, urls: ['https://radio.example/live'] })));
    assert.equal(R.current().length, 200);
    assert.equal(setup([], storage).R.current().length, 200);
    assert.equal(R.savedStation({ id: 'rb:' + uuid(1), title: 'Bad', urls: ['http://radio.example/live'] }), null);
});

test('countries and genres are fetched only on demand, with pagination', async () => {
    const { R, requests } = setup([{ name: 'United Kingdom', iso_3166_1: 'GB', stationcount: 100 }]);
    assert.equal(requests.length, 0);
    const page = await R.categories('countries', 50);
    assert.equal(page.entries[0].code, 'GB');
    assert.equal(new URL(requests[0].url).searchParams.get('offset'), '50');
    assert.ok(new URL(requests[0].url).pathname.endsWith('/countries'));
});

test('play counters are never sent for browsing and are throttled for actual play notifications', async () => {
    const { R, requests } = setup([station(1)]);
    await R.search({});
    assert.ok(requests.every(request => !request.url.includes('/json/url/')));
    R.countClick('rb:' + uuid(1));
    R.countClick('rb:' + uuid(1));
    R.countClick('bad-id');
    await Promise.resolve();
    assert.equal(requests.filter(request => request.url.includes('/json/url/')).length, 1);
});
