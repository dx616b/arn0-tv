import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
const player = css.match(/#home \.music-bar \{([^}]+)\}/)[1];

test('music width and position no longer depend on resource values or visibility', () => {
    assert.match(player, /width: var\(--solo-row-width\)/);
    assert.match(player, /right: var\(--edge\)/);
    assert.doesNotMatch(source, /alignMusicToStats|--music-row-width|--music-right/);
});

test('Home music moves up by 20px while retaining its layout-mode offset', () => {
    assert.match(player, /top: calc\(32px \+ var\(--home-music-drop, 0px\)\)/);
});

test('resources stay at the screen edge and follow the header vertically without affecting the player', () => {
    assert.match(css, /\.home-system \{[^}]*right: 10px/);
    assert.match(css, /\.home-system \{[^}]*width: max-content/);
    assert.match(css, /\.home-system \{[^}]*top: var\(--home-resources-top, 254px\)/);
    assert.doesNotMatch(css, /--home-gear-top/);
    assert.doesNotMatch(css, /--home-resources-right/);
});
