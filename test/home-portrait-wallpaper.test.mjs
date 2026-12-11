import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/wallpaper.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');

function fakeImage() {
    const classes = new Set();
    return {
        src: '', naturalWidth: 1080, naturalHeight: 1920,
        classList: {
            add: name => classes.add(name),
            remove: (...names) => names.forEach(name => classes.delete(name)),
            toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
            contains: name => classes.has(name)
        },
        removeAttribute(name) { if (name === 'src') this.src = ''; }
    };
}

function runDisplay(entry, dimensions) {
    const images = [];
    function Image() {
        const image = fakeImage();
        image.naturalWidth = dimensions.width;
        image.naturalHeight = dimensions.height;
        images.push(image);
        return image;
    }
    const photo = fakeImage();
    const blur = fakeImage();
    const ctx = vm.createContext({
        token: 0, lastHomeUrl: '', unfitHomeKeys: {}, homeSkipBusy: false,
        Prefs: { get: () => ({ wallpaper: { mode: 'photo' } }) },
        Image,
        bgPhoto: () => photo,
        bgPhotoBlur: () => blur,
        bg: () => ({ style: {} }),
        homeUrls: () => [entry.file],
        homeFitReason: () => '',
        needsOrientProbe: () => false,
        setScrim: () => {},
        clearBlur: element => {
            element.onerror = null;
            element.classList.remove('on');
            element.removeAttribute('src');
        },
        DevLog: { log: () => {} },
        LiveHistory: { markFailed: () => {} },
        next: () => {}
    });
    const start = source.indexOf('    function display(w) {');
    const end = source.indexOf('\n    function currentKey()', start);
    assert.ok(start >= 0 && end > start);
    vm.runInContext(source.slice(start, end), ctx);
    ctx.display(entry);
    images[0].onload();
    return { photo, blur };
}

test('Home portrait photos use the 0.9.12 full-bleed crop without blurred side fill', () => {
    assert.match(css, /\.bg-photo\.portrait\s*\{[^}]*object-fit: cover;[^}]*object-position: center 25%;/);
    const { photo, blur } = runDisplay(
        { key: 'portrait', file: 'portrait.jpg', thumb: 'portrait-thumb.jpg', remote: true },
        { width: 1080, height: 1920 }
    );
    assert.equal(photo.classList.contains('portrait'), true);
    assert.equal(blur.classList.contains('on'), false);
    assert.equal(blur.src, '');
});

test('landscape Home wallpapers do not retain portrait blur pillars', () => {
    const { photo, blur } = runDisplay(
        { key: 'landscape', file: 'landscape.jpg', thumb: 'landscape-thumb.jpg', remote: true },
        { width: 1920, height: 1080 }
    );
    assert.equal(photo.classList.contains('portrait'), false);
    assert.equal(blur.classList.contains('on'), false);
    assert.equal(blur.src, '');
});
