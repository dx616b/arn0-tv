import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/screensaver.js', import.meta.url), 'utf8');
function functionSource(name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n    }', start) + '\n    }'.length);
}

function timers() {
    const map = new Map();
    let n = 0;
    return {
        setTimeout: fn => { map.set(++n, fn); return n; },
        clearTimeout: id => map.delete(id),
        fire: () => { const q = [...map.values()]; map.clear(); q.forEach(fn => fn()); },
        size: () => map.size
    };
}

test('a photo is revealed only after the TV has decoded it', async () => {
    const t = timers();
    const ctx = vm.createContext({ DECODE_MAX_MS: 1500, renderTestOn: () => [], setTimeout: t.setTimeout, clearTimeout: t.clearTimeout });
    vm.runInContext(functionSource('whenDecoded'), ctx);
    let finishDecode;
    const img = { decode: () => new Promise(resolve => { finishDecode = resolve; }) };
    let revealed = 0;
    ctx.whenDecoded(img, () => { revealed++; });
    assert.equal(revealed, 0, 'not while the decode is still running');
    finishDecode();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(revealed, 1);
    assert.equal(t.size(), 0, 'the safety timer is cleared');
    t.fire();
    assert.equal(revealed, 1, 'and never fires a second reveal');
});

test('a failed decode, a missing decode() and a stuck decode all still reveal, once', async () => {
    const t = timers();
    const ctx = vm.createContext({ DECODE_MAX_MS: 1500, renderTestOn: () => [], setTimeout: t.setTimeout, clearTimeout: t.clearTimeout });
    vm.runInContext(functionSource('whenDecoded'), ctx);

    let a = 0;
    ctx.whenDecoded({ decode: () => Promise.reject(new Error('EncodingError')) }, () => { a++; });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(a, 1, 'rejected decode');

    let b = 0;
    ctx.whenDecoded({}, () => { b++; });
    assert.equal(b, 1, 'no decode(): reveal at once');

    let c = 0;
    ctx.whenDecoded({ decode: () => new Promise(() => {}) }, () => { c++; });
    assert.equal(c, 0);
    t.fire();
    assert.equal(c, 1, 'a decode that never settles cannot hold a photo change forever');
});

test('a hidden layer stops animating and drops its picture after the fade, unless it came back', () => {
    const t = timers();
    const attrs = new Set(['img-src', 'blur-src']);
    const makeEl = name => ({ style: {}, removeAttribute: a => attrs.delete(name + '-' + a), onerror: () => {} });
    const imgEl = makeEl('img');
    const blurEl = makeEl('blur');
    const layer = {
        style: { transition: 'transform 75000ms linear', transform: 'translate3d(40px,0,0)' },
        classList: { contains: () => false }, _leg: { dur: 1 }, _frozen: {}, _release: 0,
        querySelector: () => imgEl, querySelectorAll: () => [blurEl]
    };
    const sharp = { style: { transition: 'transform 9ms', transform: 'scale(1.2)' } };
    const ctx = vm.createContext({
        FADE_MS: 2000, renderTestOn: () => [], open: true, layers: [layer, {}], front: 1,
        sharpEl: () => sharp, stopStep: () => {}, releaseCanvas: () => {}, setTimeout: t.setTimeout, clearTimeout: t.clearTimeout
    });
    vm.runInContext(functionSource('releaseHidden'), ctx);

    ctx.releaseHidden(layer);
    assert.equal(layer.style.transition, 'transform 75000ms linear', 'untouched until the fade is over');
    t.fire();
    assert.equal(layer.style.transition, 'none');
    assert.equal(layer.style.transform, 'translate3d(0,0,0)');
    assert.equal(sharp.style.transition, 'none');
    assert.equal(layer._leg, null);
    assert.equal(attrs.has('img-src') || attrs.has('blur-src'), false, 'decoded picture released');

    // It became the visible layer again before the timer: leave it alone.
    const shown = { ...layer, style: { transition: 'x', transform: 'y' }, _release: 0 };
    ctx.layers = [shown, {}];
    ctx.front = 0;
    ctx.releaseHidden(shown);
    t.fire();
    assert.equal(shown.style.transition, 'x');
});

test('the Lab log names the file type, including when the extension is in the query', () => {
    const ctx = vm.createContext({});
    vm.runInContext(functionSource('photoKind'), ctx);
    assert.equal(ctx.photoKind('https://cdn.example/a/photo.JPG'), 'jpg');
    assert.equal(ctx.photoKind('https://www.bing.com/th?id=OHR.Moraine_1920x1080.jpg&rf=x'), 'jpg');
    assert.equal(ctx.photoKind('https://x/y.webp?w=1920'), 'webp');
    assert.equal(ctx.photoKind('https://immich/api/assets/1/thumbnail?size=fullsize'), 'image');
    assert.equal(ctx.photoKind(''), 'image');
});

test('every reveal goes through the decode wait, and the hidden layer is released after a swap', () => {
    assert.equal((source.match(/swap\(urls\[(?:ui|0)\], /g) || []).length, 4);
    assert.equal((source.match(/whenDecoded\(img, function \(\) \{ swap\(/g) || []).length, 4, 'no bare swap()');
    assert.match(source, /old\.style\.opacity = '0';\s*releaseHidden\(old\);/);
    assert.match(source, /clearTimeout\(back\._release\);/);
});
