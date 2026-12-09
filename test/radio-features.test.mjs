import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createLauncherSandbox } from './harness.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const plain = (v) => JSON.parse(JSON.stringify(v));

// The radio stack on top of the shared sandbox. UI and Subsonic are stubbed: the tests never play audio.
function radioSandbox(opts) {
    const ctx = createLauncherSandbox(opts);
    ctx.URL = URL;
    vm.runInContext(`
        window.UI = { toast: function () {}, busy: function (p) { return p; }, menu: function () {}, refresh: function () {},
            renderBar: function () {}, isVisible: function () { return false; } };
        window.Subsonic = { configured: function () { return false; }, cfg: function () { return {}; } };
        window.Sound = { play: function () {} };
    `, ctx);
    for (const rel of ['src/js/radio-browser.js', 'src/js/somafm.js', 'src/js/radio-plan.js', 'src/js/music.js']) {
        vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), ctx, { filename: rel });
    }
    return ctx;
}

test('new music preferences are kept across a reload', function () {
    const saved = {
        music: {
            favourites: [{ type: 'station', id: 'rrdeep', title: 'Deep', genre: 'HOUSE' }],
            customList: [{ id: '1', title: 'ice2.somafm.com', url: 'https://ice2.somafm.com/x-128-mp3' }],
            radioNav: 'list',
            somaSelected: { id: 'groovesalad', title: 'Groove Salad', genre: 'ambient', urls: ['https://ice2.somafm.com/g'] }
        }
    };
    const ctx = radioSandbox({ prefs: saved });
    const m = vm.runInContext('Prefs.get().music', ctx);
    assert.equal(m.favourites.length, 1, 'favourites survive load');
    assert.equal(m.customList[0].title, 'ice2.somafm.com', 'Your list survives load');
    assert.equal(m.radioNav, 'list');
    assert.equal(m.somaSelected.id, 'groovesalad');
});

test('Your list: adds https streams only, names them from the address', function () {
    const ctx = radioSandbox();
    const ok = vm.runInContext(`Music.addCustomUrl('https://ice2.somafm.com/x-128-mp3')`, ctx);
    assert.equal(ok.title, 'ice2.somafm.com');
    assert.equal(ok.url, 'https://ice2.somafm.com/x-128-mp3');
    assert.equal(vm.runInContext(`Music.addCustomUrl('http://insecure.example/a.mp3')`, ctx), null);
    assert.equal(vm.runInContext(`Music.addCustomUrl('   ')`, ctx), null);
    assert.equal(vm.runInContext(`Music.customList().length`, ctx), 1);
    assert.equal(vm.runInContext(`Music.customStations()[0].id`, ctx), 'custom:' + ok.id);
});

test('Your list: entries added in the same millisecond keep distinct ids', function () {
    const ctx = radioSandbox();
    const ids = vm.runInContext(`[
        Music.addCustomUrl('https://a.example/1.mp3').id,
        Music.addCustomUrl('https://a.example/2.mp3').id,
        Music.addCustomUrl('https://a.example/3.mp3').id
    ]`, ctx);
    assert.equal(new Set(plain(ids)).size, 3);
});

test('Your list: removing one entry keeps the others', function () {
    const ctx = radioSandbox();
    const a = vm.runInContext(`Music.addCustomUrl('https://a.example/1.mp3')`, ctx);
    const b = vm.runInContext(`Music.addCustomUrl('https://b.example/2.mp3')`, ctx);
    vm.runInContext(`Music.removeCustomUrl('${a.id}')`, ctx);
    const left = vm.runInContext(`Music.customList()`, ctx);
    assert.deepEqual(plain(left.map(function (c) { return c.id; })), [b.id]);
});

test('Your list: removing the playing entry stops rather than switching to an unrelated station', function () {
    const ctx = radioSandbox();
    const a = vm.runInContext(`Music.addCustomUrl('https://a.example/1.mp3')`, ctx);
    vm.runInContext(`Prefs.get().music.radioId = 'custom:${a.id}'; Prefs.save();`, ctx);
    vm.runInContext(`Music.removeCustomUrl('${a.id}')`, ctx);
    const radioId = vm.runInContext(`Prefs.get().music.radioId`, ctx);
    assert.notEqual(radioId, 'custom:' + a.id);
    assert.equal(radioId, '');
    assert.equal(vm.runInContext('Prefs.get().music.playing', ctx), false);
});

test('Next goes through: only the three choices are kept', function () {
    const ctx = radioSandbox();
    vm.runInContext(`Music.setRadioNav('favourites')`, ctx);
    assert.equal(vm.runInContext(`Prefs.get().music.radioNav`, ctx), 'favourites');
    vm.runInContext(`Music.setRadioNav('list')`, ctx);
    assert.equal(vm.runInContext(`Prefs.get().music.radioNav`, ctx), 'list');
    vm.runInContext(`Music.setRadioNav('everything')`, ctx);
    assert.equal(vm.runInContext(`Prefs.get().music.radioNav`, ctx), 'all');
});

test('Favourites Next: station then playlist, without skipping the playlist', async function () {
    const ctx = radioSandbox();
    const sid = 'rb:11111111-1111-4111-8111-111111111111';
    vm.runInContext(`RadioBrowser.remember([{ id: '${sid}', title: 'Station', genre: 'Jazz', urls: ['https://radio.example/stream.mp3'] }])`, ctx);
    vm.runInContext(`
        window.Audio = function () {
            this.play = function () { return Promise.resolve(); };
            this.pause = function () {};
            this.load = function () {};
            this.removeAttribute = function () {};
            this.addEventListener = function () {};
        };
        document.body = { appendChild: function () {} };
        document.getElementById = function () { return null; };
        window.Subsonic = {
            configured: function () { return true; },
            cfg: function () { return { baseUrl: 'http://n.example', user: 'u', password: 'p' }; },
            getPlaylist: function (id) {
                return Promise.resolve({
                    id: id, name: 'Mix',
                    songs: [
                        { id: 's1', title: 'One', artist: 'A' },
                        { id: 's2', title: 'Two', artist: 'B' }
                    ]
                });
            },
            streamUrl: function (id) { return 'http://n.example/' + id; },
            getRandomSongs: function () { return Promise.resolve([]); }
        };
        Prefs.get().music.favourites = [
            { type: 'station', id: '${sid}', title: 'Station' },
            { type: 'playlist', id: 'p1', title: 'Mix' }
        ];
        Prefs.get().music.radioNav = 'favourites';
        Prefs.get().music.source = 'radio';
        Prefs.get().music.radioId = '${sid}';
        Prefs.get().music.enabled = true;
        Prefs.get().music.playing = true;
        Prefs.save();
    `, ctx);

    try {
        await vm.runInContext(`(async function () {
            Music.next();
            await new Promise(function (r) { setTimeout(r, 80); });
        })()`, ctx);

        assert.equal(vm.runInContext('Prefs.get().music.source', ctx), 'playlist');
        assert.equal(vm.runInContext('Prefs.get().music.playlistId', ctx), 'p1');

        // Inside a playlist, Next / track-end stay on songs — do not jump back to radio.
        await vm.runInContext(`(async function () {
            Music.next();
            await new Promise(function (r) { setTimeout(r, 80); });
        })()`, ctx);
        assert.equal(vm.runInContext('Prefs.get().music.source', ctx), 'playlist');
        assert.equal(vm.runInContext('Prefs.get().music.playlistId', ctx), 'p1');
    } finally {
        // Drop connect/watch timers so the test runner can exit.
        vm.runInContext('Music.pause()', ctx);
    }
});

test('Radio Browser: no retired built-in stations are offered before browsing', function () {
    const ctx = radioSandbox();
    assert.equal(vm.runInContext('Music.radioStations().length', ctx), 0);
    assert.equal(vm.runInContext("Music.setRadio('rrdeep', false)", ctx), null);
});

test('Radio Browser: selected stations and favourite stream snapshots survive reloads', function () {
    const id = 'rb:11111111-1111-4111-8111-111111111111';
    const station = { id, title: 'Jazz', genre: 'jazz', urls: ['https://radio.example/live.mp3'] };
    const ctx = radioSandbox({ prefs: { music: { source: 'radio', radioId: id,
        browserSelected: station, favourites: [{ ...station, type: 'station' }] } } });
    const names = plain(vm.runInContext('Music.radioStations().map(s => s.id)', ctx));
    assert.deepEqual(names, [id]);
    assert.equal(vm.runInContext(`Music.setRadio('${id}', false).title`, ctx), 'Jazz');
});

test('retired Radio Record selections do not autoplay or silently become another station', function () {
    const ctx = radioSandbox({ prefs: { music: { source: 'radio', radioId: 'rrdeep', playing: true, enabled: true,
        favourites: [{ type: 'station', id: 'rrdeep', title: 'Deep' }] } } });
    vm.runInContext('document.getElementById = function () { return null; }; Music.init()', ctx);
    assert.equal(vm.runInContext('Prefs.get().music.playing', ctx), false);
    assert.equal(vm.runInContext('Prefs.get().music.radioId', ctx), 'rrdeep');
    assert.equal(vm.runInContext('Prefs.get().music.favourites.length', ctx), 1);
});

test('an empty directory Next list does not interrupt Navidrome', function () {
    const ctx = radioSandbox({ prefs: { music: { source: 'random' } } });
    assert.equal(vm.runInContext("Music.selectRadioNav('radio')", ctx), false);
    assert.equal(vm.runInContext('Prefs.get().music.source', ctx), 'random');
});

test('directory favourites and quick shortcuts remain playable without the browsing cache', function () {
    const first = { id: 'rb:11111111-1111-4111-8111-111111111111', title: 'Favourite', urls: ['https://radio.example/fav.mp3'] };
    const second = { id: 'rb:22222222-1111-4111-8111-111111111111', title: 'Shortcut', urls: ['https://radio.example/quick.mp3'] };
    const ctx = radioSandbox({ prefs: {
        music: { favourites: [{ ...first, type: 'station' }] },
        quickPicks: [{ type: 'radio', id: second.id, label: second.title, station: second }]
    } });
    const ids = plain(vm.runInContext('Music.radioStations().map(s => s.id)', ctx));
    assert.deepEqual(ids, [first.id, second.id]);
    assert.equal(vm.runInContext(`Music.setRadio('${first.id}', false).title`, ctx), 'Favourite');
    assert.equal(vm.runInContext(`Music.setRadio('${second.id}', false).title`, ctx), 'Shortcut');
});

test('selected SomaFM stations are unchanged by the directory replacement', function () {
    const ctx = radioSandbox({ prefs: { music: { source: 'radio', radioId: 'somafm:groovesalad',
        somaSelected: { id: 'groovesalad', title: 'Groove Salad', genre: 'ambient', urls: ['https://ice2.somafm.com/g'] }
    } } });
    assert.equal(vm.runInContext("Music.setRadio('somafm:groovesalad', false).credit", ctx), 'SomaFM');
});

test('old radio quick shortcuts cannot silently change a Navidrome selection', function () {
    const ctx = radioSandbox({ prefs: { music: { source: 'random' } } });
    assert.equal(vm.runInContext("Music.setRadio('rrdeep', true)", ctx), null);
    assert.equal(vm.runInContext('Prefs.get().music.source', ctx), 'random');
});

function fakeRadioAudio(ctx) {
    vm.runInContext(`
        document.getElementById = function () { return null; };
        window.Audio = function () {
            window.testAudio = this;
            this.listeners = {};
            this.paused = true;
            this.currentTime = 0;
            this.play = function () { this.paused = false; return Promise.resolve(); };
            this.pause = function () { this.paused = true; };
            this.load = function () {};
            this.removeAttribute = function () { this.src = ''; };
            this.addEventListener = function (name, fn) { this.listeners[name] = fn; };
            this.emit = function (name) { this.listeners[name](); };
        };
    `, ctx);
}

test('Play keeps the selected directory station even with an empty favourites Next list', () => {
    const ctx = radioSandbox({ prefs: { music: { radioNav: 'favourites', favourites: [] } } });
    const id = 'rb:11111111-1111-4111-8111-111111111111';
    fakeRadioAudio(ctx);
    vm.runInContext(`RadioBrowser.remember([{id:'${id}',title:'Selected',urls:['https://radio.example/selected.mp3']}]);`, ctx);
    try {
        vm.runInContext(`Music.setRadio('${id}', false); Music.play();`, ctx);
        assert.equal(vm.runInContext('Music.current().id', ctx), id);
        assert.equal(vm.runInContext('testAudio.src', ctx), 'https://radio.example/selected.mp3');
    } finally { vm.runInContext('Music.pause()', ctx); }
});

test('a delayed SomaFM Next lookup cannot restart playback after Pause', async () => {
    const ctx = radioSandbox({ prefs: { music: { source: 'radio', radioNav: 'somafm' } } });
    fakeRadioAudio(ctx);
    let resolve;
    ctx.finishLookup = urls => resolve(urls);
    ctx.lookupPromise = new Promise(done => { resolve = done; });
    vm.runInContext(`
        SomaFM.current = function () { return [{id:'test',title:'Test',genres:['ambient'],pls:{mp3:'https://somafm.com/test.pls'}}]; };
        SomaFM.resolve = function () { return lookupPromise; };
        Music.next(false, true); Music.pause();
    `, ctx);
    ctx.finishLookup(['https://ice2.somafm.com/test-128-mp3']);
    await new Promise(done => setImmediate(done));
    assert.equal(vm.runInContext('Prefs.get().music.playing', ctx), false);
    assert.equal(vm.runInContext('Music.current()', ctx), null);
});

test('radio warning appears only after all mirrors fail and clears on successful playback', () => {
    const ctx = radioSandbox();
    const id = 'rb:11111111-1111-4111-8111-111111111111';
    fakeRadioAudio(ctx);
    vm.runInContext(`RadioBrowser.remember([{id:'${id}',title:'Test station',urls:[
        'https://radio.example/first.mp3','https://radio.example/second.mp3']}]);`, ctx);
    try {
        vm.runInContext(`Music.setRadio('${id}', true); testAudio.error = {code:2}; testAudio.emit('error');`, ctx);
        assert.equal(vm.runInContext(`Music.radioFailed('${id}')`, ctx), false);
        vm.runInContext("testAudio.emit('error')", ctx);
        assert.equal(vm.runInContext(`Music.radioFailed('${id}')`, ctx), true);
        vm.runInContext(`Music.setRadio('${id}', true)`, ctx);
        assert.equal(vm.runInContext(`Music.radioFailed('${id}')`, ctx), true, 'retry stays marked until audio plays');
        vm.runInContext("testAudio.emit('playing')", ctx);
        assert.equal(vm.runInContext(`Music.radioFailed('${id}')`, ctx), false);
    } finally { vm.runInContext('Music.pause()', ctx); }
});

test('autoplay refusals and aborted playback do not mark a station as broken', async () => {
    const ctx = radioSandbox();
    const id = 'rb:11111111-1111-4111-8111-111111111111';
    fakeRadioAudio(ctx);
    vm.runInContext(`RadioBrowser.remember([{id:'${id}',title:'Test station',urls:['https://radio.example/live.mp3']}]);`, ctx);
    try {
        vm.runInContext(`Music.setRadio('${id}', true); testAudio.error = {code:1}; testAudio.emit('error');`, ctx);
        assert.equal(vm.runInContext(`Music.radioFailed('${id}')`, ctx), false);
        vm.runInContext(`testAudio.play = function () { return Promise.reject({name:'NotAllowedError'}); }; Music.setRadio('${id}', true);`, ctx);
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(vm.runInContext(`Music.radioFailed('${id}')`, ctx), false);
    } finally { vm.runInContext('Music.pause()', ctx); }
});

test('Lab: the radio checks are listed for the Lab screen', function () {
    const ctx = radioSandbox();
    const labels = plain(vm.runInContext(`Music.actions().map(function (a) { return a.label; })`, ctx));
    assert.deepEqual(labels, [
        'Radio: check Radio Browser list',
        'Radio: check SomaFM list',
        'Radio: show Next list',
        'Radio: show Your list',
        'Radio: show favourites'
    ]);
});
