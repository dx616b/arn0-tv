import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const somaSource = readFileSync(new URL('../src/js/somafm.js', import.meta.url), 'utf8');
const musicSource = readFileSync(new URL('../src/js/music.js', import.meta.url), 'utf8');
function functionSource(name) {
    const start = musicSource.indexOf('    function ' + name + '(');
    const end = musicSource.indexOf('\n    }', start) + '\n    }'.length;
    return musicSource.slice(start, end);
}
function soma(payload) {
    let requests = 0;
    const ctx = vm.createContext({ Promise, Date, Http: { xhrGet: () => { requests++; return Promise.resolve(payload); } } });
    ctx.window = ctx;
    vm.runInContext(somaSource, ctx);
    return { S: ctx.SomaFM, requests: () => requests };
}
const song = { title: 'Test Song', artist: 'Test Artist', album: 'Test Album' };
const flush = () => new Promise(resolve => setImmediate(resolve));

test('SomaFM song parser accepts only matching channels and valid current song fields', () => {
    const { S } = soma();
    const parsed = S.parseNowPlaying({ id: 'groovesalad', songs: [{ ...song, albumArt: 'not downloaded' }] }, 'groovesalad');
    assert.deepEqual(JSON.parse(JSON.stringify(parsed)), song);
    assert.equal(S.parseNowPlaying({ id: 'dronezone', songs: [song] }, 'groovesalad'), null);
    assert.equal(S.parseNowPlaying({ id: 'groovesalad', songs: [] }, 'groovesalad'), null);
    assert.equal(S.parseNowPlaying({ id: 'groovesalad', songs: [{ artist: 'No title' }] }, 'groovesalad'), null);
    assert.equal('albumArt' in parsed, false);
});

test('SomaFM metadata is found for provider selections and recognized directory/custom stream URLs', () => {
    const { S } = soma();
    assert.equal(S.channelForStation({ id: 'somafm:groovesalad' }), 'groovesalad');
    assert.equal(S.channelForStation({ id: 'rb:test', urls: ['https://ice2.somafm.com/dronezone-128-mp3'] }), 'dronezone');
    assert.equal(S.channelForStation({ url: 'https://ice1.somafm.com/lush-64-aac' }), 'lush');
    assert.equal(S.channelForStation({ urls: ['https://ice2.somafm.com.evil.example/lush-128-mp3'] }), null);
    assert.equal(S.channelForStation({ urls: ['https://other.example/live'] }), null);
});

test('now-playing feed is fetched on demand, coalesced and cached without audio/artwork requests', async () => {
    const f = soma({ id: 'groovesalad', songs: [song] });
    assert.equal(f.requests(), 0);
    const [a, b] = await Promise.all([f.S.nowPlaying('groovesalad'), f.S.nowPlaying('groovesalad')]);
    assert.equal(a.title, 'Test Song');
    assert.equal(b.title, 'Test Song');
    await f.S.nowPlaying('groovesalad');
    assert.equal(f.requests(), 1);
    assert.equal(await f.S.nowPlaying('../bad'), null);
    assert.equal(f.requests(), 1);
});

function controller(getTrack = () => Promise.resolve(song)) {
    let now = 100000;
    let active = true;
    let calls = 0;
    let updates = 0;
    const s = soma().S;
    const ctx = vm.createContext({
        radioMetadataPending: null, radioMetadataNextAt: 0, radioMetadataStation: '', radioPlayGen: 1,
        current: { id: 'somafm:groovesalad', title: 'Groove Salad', radio: true, track: null },
        Date: { now: () => now },
        wantPlaying: () => active, isRadio: () => true, isPlaying: () => active,
        prefs: () => ({ radioId: ctx.current.id }),
        findStation: id => ({ id, urls: ['https://other.example/live'] }),
        notify: () => { updates++; },
        SomaFM: { channelForStation: s.channelForStation, nowPlaying: () => { calls++; return getTrack(); } }
    });
    ctx.window = ctx;
    for (const name of ['resetRadioMetadata', 'refreshRadioMetadata']) vm.runInContext(functionSource(name), ctx);
    return { ctx, advance: ms => { now += ms; }, pause: () => { active = false; ctx.resetRadioMetadata(); },
        calls: () => calls, updates: () => updates };
}

test('radio metadata updates at most every 30 seconds and preserves the station identity', async () => {
    const f = controller();
    f.ctx.refreshRadioMetadata(); await flush();
    assert.equal(f.ctx.current.title, 'Groove Salad');
    assert.equal(f.ctx.current.track.title, 'Test Song');
    assert.equal(f.updates(), 1);
    f.ctx.refreshRadioMetadata(); f.advance(29999); f.ctx.refreshRadioMetadata(); await flush();
    assert.equal(f.calls(), 1);
    f.advance(1); f.ctx.refreshRadioMetadata(); await flush();
    assert.equal(f.calls(), 2);
    assert.equal(f.updates(), 1, 'unchanged metadata does not restart rendering/marquees');
});

test('paused/hidden playback and unsupported directory stations do not fetch song information', async () => {
    const f = controller();
    f.pause(); f.ctx.refreshRadioMetadata(); await flush();
    assert.equal(f.calls(), 0);
    const other = controller();
    other.ctx.current.id = 'rb:other'; other.ctx.refreshRadioMetadata(); await flush();
    assert.equal(other.calls(), 0);
});

test('late song replies cannot overwrite a newly selected station or paused playback', async () => {
    let finish;
    const f = controller(() => new Promise(resolve => { finish = resolve; }));
    f.ctx.refreshRadioMetadata();
    f.ctx.current = { id: 'somafm:dronezone', title: 'Drone Zone', track: null };
    f.ctx.radioPlayGen++;
    finish(song); await flush();
    assert.equal(f.ctx.current.track, null);
    assert.equal(f.updates(), 0);
    const p = controller(() => new Promise(resolve => { finish = resolve; }));
    p.ctx.refreshRadioMetadata(); p.pause(); finish(song); await flush();
    assert.equal(p.ctx.current.track, null);
});

test('missing metadata falls back to station name without affecting playback', async () => {
    const f = controller(() => Promise.resolve(null));
    f.ctx.current.track = song;
    f.ctx.refreshRadioMetadata(); await flush();
    assert.equal(f.ctx.current.title, 'Groove Salad');
    assert.equal(f.ctx.current.track, null);
    assert.equal(f.ctx.isPlaying(), true);
    assert.equal(f.updates(), 1);
});
