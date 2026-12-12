import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/js/wallpaper.js', import.meta.url), 'utf8');

test('Home wallpaper timer only checks scheduled changes, not Live queue maintenance', () => {
    const match = source.match(/ {4}function pollHomeWallpaper\(\) \{[\s\S]*?\n {4}\}/);
    assert.ok(match, 'Home poll helper exists');
    assert.match(source, /setInterval\(pollHomeWallpaper,\s*5\s*\*\s*1000\);/);
    assert.doesNotMatch(match[0], /ensureLive|backgroundFill/);

    let isDue = false;
    let nextCalls = 0;
    let saverOpen = false;
    const screensaver = { isOpen: () => saverOpen };
    const context = {
        window: { Screensaver: screensaver },
        Screensaver: screensaver,
        document: { hidden: false },
        due: () => isDue,
        next: () => { nextCalls++; }
    };
    const pollHomeWallpaper = vm.runInNewContext('(' + match[0].trim() + ')', context);

    pollHomeWallpaper();
    assert.equal(nextCalls, 0, 'does no work when no photo change is due');
    isDue = true;
    pollHomeWallpaper();
    assert.equal(nextCalls, 1, 'keeps scheduled photo changes working');
    context.document.hidden = true;
    pollHomeWallpaper();
    assert.equal(nextCalls, 1, 'does not rotate while the app is hidden');
    context.document.hidden = false;
    saverOpen = true;
    pollHomeWallpaper();
    assert.equal(nextCalls, 1, 'leaves photo changes to the screen saver while it is open');
});
