import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const homeSource = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
const appearanceSource = readFileSync(new URL('../src/js/appearance.js', import.meta.url), 'utf8');
const settingsSource = readFileSync(new URL('../src/js/settings-appearance.js', import.meta.url), 'utf8');
const prefsSource = readFileSync(new URL('../src/js/prefs.js', import.meta.url), 'utf8');

function idleTimer(selectionFade) {
    const start = homeSource.indexOf('    function resetHomeIdleTimer() {');
    const end = homeSource.indexOf('\n    }', start) + '\n    }'.length;
    const classes = new Set();
    const classList = {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name)
    };
    const focused = { classList };
    const home = {
        classList,
        querySelector: (selector) => selector === '.focused' ? focused : null
    };
    const hints = { classList: { add() {}, remove() {} } };
    let timerCallback = null;
    const sandbox = {
        UI: { isVisible: () => true },
        rearrange: { active: false },
        Prefs: { get: () => ({ appearance: { selectionFade } }) },
        $: (id) => id === 'home' ? home : (id === 'hints' ? hints : null),
        clearTimeout() {},
        setTimeout(callback) { timerCallback = callback; }
    };
    const body = homeSource.slice(start, end);
    vm.runInNewContext(
        'var homeIdleTimer = null; var idleFocusEl = null; var HOME_IDLE_MS = 3000;\n' +
        body + '\nresetHomeIdleTimer();',
        sandbox
    );
    assert.ok(timerCallback, 'idle timer is scheduled');
    timerCallback();
    return classes;
}

test('the selected Home tile fades after idle by default', () => {
    assert.ok(idleTimer(true).has('idle-focus-hidden'));
    assert.ok(idleTimer(undefined).has('idle-focus-hidden'), 'older saves keep the fade');
});

test('Selection fade Off keeps the selected Home tile highlighted', () => {
    assert.equal(idleTimer(false).has('idle-focus-hidden'), false);
});

test('Appearance exposes the Selection fade switch and restores a faded selection when off', () => {
    assert.match(settingsSource, /title: 'Selection fade',\s*key: 'selectionFade'/);
    assert.match(prefsSource, /selectionFade: true/);
    const applyStart = appearanceSource.indexOf('    function apply() {');
    const applyEnd = appearanceSource.indexOf('\n    }', applyStart) + '\n    }'.length;
    assert.match(appearanceSource.slice(applyStart, applyEnd),
        /if \(p\.selectionFade === false\) \{[\s\S]*?idle-focus-hidden[\s\S]*?classList\.remove\('idle-focus-hidden'\)/);
});
