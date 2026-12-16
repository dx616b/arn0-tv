import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/screensaver.js', import.meta.url), 'utf8');
function fn(name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    return source.slice(start, end);
}
const KEY = { UP: 38, DOWN: 40, LEFT: 37, RIGHT: 39, ENTER: 13, BACK: 10009, ESC: 27, BACKSPACE: 8 };
function menu() {
    let rotations = 0;
    const ctx = vm.createContext({ menuStack: [], menuBuilder: null, menuIndex: 0, menuItems: [],
        menuOpen: true, menuArmed: true, saverMenuRevision: 0, Music: {}, UI: { KEY },
        renderMenu() {}, closeMenu() { ctx.menuOpen = false; },
        sourceNow: () => 'photos', pictureMenuLabel: () => 'Photos',
        rotateRow: () => ({ label: 'Rotate ' + rotations, toggle: () => rotations++ }),
        excludeScreenSaverPicture() {},
        sourceRows: () => [{ label: 'Photos' }, ctx.backRow()],
        musicRows: () => [{ label: 'Favourites' }, ctx.backRow()] });
    ctx.window = ctx;
    for (const name of ['menuList', 'pictureRows', 'backRow', 'enterMenu', 'backMenu', 'refreshMenuRows',
        'openPictureMenu', 'openSourceMenu', 'openMusicMenu', 'menuKey']) vm.runInContext(fn(name), ctx);
    ctx.menuBuilder = ctx.menuList;
    ctx.menuItems = ctx.menuBuilder();
    return { ctx, rotations: () => rotations };
}

test('screensaver menu uses an 85% opaque backdrop for readability over photos', () => {
    const css = readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
    const menu = css.match(/\.ss-menu \{([^}]+)\}/)[1];
    assert.match(menu, /background: rgba\(10, 12, 18, 0\.85\)/);
});

test('Hold OK menu has Pictures, Music and Close, with nested Back restoring the parent', () => {
    const { ctx } = menu();
    assert.deepEqual(Array.from(ctx.menuItems, row => row.label), ['Pictures', 'Music', 'Close']);
    ctx.menuKey(KEY.RIGHT);
    assert.match(ctx.menuItems[0].label, /Picture source/);
    ctx.menuKey(KEY.ENTER);
    assert.equal(ctx.menuItems[0].label, 'Photos');
    assert.equal(ctx.menuStack.length, 2);
    ctx.menuKey(KEY.LEFT);
    assert.match(ctx.menuItems[0].label, /Picture source/);
    ctx.menuKey(KEY.BACK);
    assert.deepEqual(Array.from(ctx.menuItems, row => row.label), ['Pictures', 'Music', 'Close']);
    ctx.menuKey(KEY.DOWN);ctx.menuKey(KEY.ENTER);
    assert.equal(ctx.menuItems[0].label, 'Favourites');
    ctx.menuKey(KEY.BACK);
    assert.equal(ctx.menuIndex, 1);
});

test('OK toggles Rotate in place without losing the Pictures submenu or its parent', () => {
    const f = menu();
    f.ctx.menuKey(KEY.ENTER);
    f.ctx.menuKey(KEY.DOWN);
    f.ctx.menuKey(KEY.ENTER);
    assert.equal(f.rotations(), 1);
    assert.equal(f.ctx.menuOpen, true);
    assert.equal(f.ctx.menuStack.length, 1);
    assert.equal(f.ctx.menuItems[1].label, 'Rotate 1');
});

test('held OK repeats cannot select the first item until the opening key is released', () => {
    const { ctx } = menu();
    ctx.menuArmed = false;
    ctx.menuKey(KEY.ENTER);
    assert.equal(ctx.menuStack.length, 0);
    assert.equal(ctx.menuOpen, true);
});

function controls() {
    const counts = { next: 0, prev: 0, right: 0, left: 0, holds: [], shows: 0 };
    const ctx = vm.createContext({ directionDown: 0, menuOpen: false, dark: false, screenIsOff: false, chromeHidden: false,
        enterTimer: null, UI: { KEY }, touchChrome() {},
        musicReady: () => true, canAdvance: () => true,
        Music: { next: () => counts.next++, prev: () => counts.prev++ },
        prevPhoto: () => counts.left++, stepForward: () => counts.right++,
        startHold: key => counts.holds.push(key), openMenu() {}, close() {},
        clearTimeout() {}, menuKey() {}, wakeFromDark() {},
        showChrome() { counts.shows++; ctx.chromeHidden = false; } });
    const base = source.indexOf("UI.register('screensaver', {");
    const start = source.indexOf('function (k)', source.indexOf('onKey:', base));
    const end = source.indexOf('\n            },\n            onBack:', start) + '\n            }'.length;
    const handler = vm.runInContext('(' + source.slice(start, end) + ')', ctx);
    return { ctx, counts, handler };
}

test('screen saver arrows act immediately, once per press, and only OK starts a hold timer', () => {
    const { ctx, counts, handler } = controls();
    handler(KEY.UP);handler(KEY.UP);
    assert.equal(counts.next, 1);
    ctx.directionDown = 0;handler(KEY.DOWN);
    ctx.directionDown = 0;handler(KEY.LEFT);
    ctx.directionDown = 0;handler(KEY.RIGHT);
    assert.equal(counts.prev, 1);assert.equal(counts.left, 1);assert.equal(counts.right, 1);
    assert.deepEqual(counts.holds, []);
    handler(KEY.ENTER);
    assert.deepEqual(counts.holds, [KEY.ENTER]);
    assert.doesNotMatch(source, /openShortcut|ss-hold-direction/);
});

test('holding OK while the saver text is faded reveals it and starts the menu hold in one go', () => {
    const { ctx, counts, handler } = controls();
    ctx.chromeHidden = true;
    handler(KEY.ENTER);
    assert.equal(counts.shows, 1);
    assert.equal(ctx.chromeHidden, false);
    assert.deepEqual(counts.holds, [KEY.ENTER]);
});

test('the saver hold started while text is faded opens the menu when held and toggles play when tapped', () => {
    const start = source.indexOf('    function startHold(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    const holdSource = source.slice(start, end);
    const keyupStart = source.indexOf("    document.addEventListener('keyup', function (e) {");
    const keyupEnd = source.indexOf('\n    });', keyupStart) + '\n    });'.length;
    const keyupSource = source.slice(keyupStart, keyupEnd);
    let keyup = null;
    let callback = null;
    let opens = 0;
    let toggles = 0;
    const ctx = vm.createContext({
        directionDown: 0, open: true, menuOpen: false, menuArmed: false, UI: { KEY },
        HOLD_MS: 400, enterTimer: null, holdKey: 0, holdFired: false,
        window: {}, HoldRing: { start() {} },
        togglePlay() { toggles++; },
        setTimeout(fn) { callback = fn; ctx.enterTimer = 1; return 1; },
        clearTimeout() { ctx.enterTimer = null; },
        document: { addEventListener(event, cb) { if (event === 'keyup') keyup = cb; } }
    });
    vm.runInContext(holdSource + '\n' + keyupSource, ctx);

    // Tap: releasing OK before the hold time reveals/toggles play instead of opening the menu.
    ctx.startHold(KEY.ENTER, () => { opens++; });
    keyup({ keyCode: KEY.ENTER });
    assert.equal(toggles, 1);
    assert.equal(opens, 0);

    // Hold: the menu opens at HOLD_MS and releasing OK does not also toggle play.
    ctx.startHold(KEY.ENTER, () => { opens++; });
    callback();
    assert.equal(opens, 1);
    keyup({ keyCode: KEY.ENTER });
    assert.equal(toggles, 1);
    assert.equal(opens, 1);
});
