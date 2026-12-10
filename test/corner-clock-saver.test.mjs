import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const ui = read('src/js/ui.js');

function cornerClock({ current, settingsVisible, homeHidden = true }) {
    const classes = new Set(['hidden']);
    const corner = { classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } };
    const stage = { classList: { toggle() {} } };
    const home = { classList: { contains: c => c === 'hidden' && homeHidden } };
    const ctx = vm.createContext({
        current,
        $: id => (id === 'corner-clock' ? corner : id === 'home' ? home : null),
        Prefs: { get: () => ({ homeHeader: { clock: { visible: true } } }) },
        Appearance: { renderClock() {} },
        fitCornerClock() {},
        document: { querySelector: () => (settingsVisible ? {} : null), getElementById: () => stage }
    });
    const start = ui.indexOf('    function updateCornerClock(');
    vm.runInContext(ui.slice(start, ui.indexOf('\n    }\n', start) + 7), ctx);
    ctx.updateCornerClock();
    return !classes.has('hidden');
}

test('the Settings corner clock shows on a Settings page and never over the saver', () => {
    assert.equal(cornerClock({ current: 'screensaver-settings', settingsVisible: true }), true);
    // the page the saver fades in over is still mounted for a moment: the clock must stay away
    assert.equal(cornerClock({ current: 'screensaver', settingsVisible: true }), false);
    assert.equal(cornerClock({ current: 'screensaver', settingsVisible: false }), false);
});

test('a clock refresh with no Home or Settings page showing still hides the corner clock, and the crossfade refreshes it when the page is hidden', () => {
    assert.match(read('src/js/home.js'), /if \(!homeVisible && !settingsVisible\) \{\s*UI\.updateCornerClock\(\);\s*return;\s*\}/);
    assert.match(read('src/js/screensaver.js'), /under\.classList\.add\('hidden'\);\s*if \(window\.UI && UI\.updateCornerClock\) UI\.updateCornerClock\(\);/);
});
