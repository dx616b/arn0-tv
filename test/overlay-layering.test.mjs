import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
function zIndex(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = css.match(new RegExp(escaped + ' \\{[^}]*z-index: (\\d+)'));
    assert.ok(match, 'Missing explicit stacking level for ' + selector);
    return Number(match[1]);
}

test('menus and dialogs cover Home clock/weather and the shared corner clock', () => {
    assert.ok(zIndex('.overlay') > zIndex('.corner-clock'));
    assert.ok(zIndex('.overlay') > zIndex('#screensaver'));
    const headerRule = css.match(/\.clock-main,\s*\.home-weather \{[^}]*z-index: (\d+)/);
    assert.ok(headerRule);
    assert.ok(zIndex('.overlay') > Number(headerRule[1]));
});

test('table menus retain their original transparency while only layering changes', () => {
    const panel = css.match(/\.menu-box\.menu-with-settings \{([^}]+)\}/)[1];
    assert.match(panel, /background: rgba\(12, 14, 20, 0\.78\);/);
    assert.match(panel, /border: 1px solid rgba\(255, 255, 255, 0\.08\);/);
    const row = css.slice(css.indexOf('#menu-list li.menu-setting {')).split('}')[0];
    const action = css.slice(css.indexOf('#menu-list li.menu-setting-action {')).split('}')[0];
    assert.match(row, /background: rgba\(255, 255, 255, 0\.06\);/);
    assert.match(action, /background: rgba\(255, 255, 255, 0\.03\);/);
});

test('remote hints remain above modal dimming, while busy/toast layers remain above hints', () => {
    assert.ok(zIndex('#rename') > zIndex('.overlay'));
    assert.ok(zIndex('.hints') > zIndex('#rename'));
    assert.ok(zIndex('#busy') > zIndex('.hints'));
    assert.ok(zIndex('#toast') > zIndex('.hints'));
});
