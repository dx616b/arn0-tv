import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const homeSource = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
const musicSource = readFileSync(new URL('../src/js/music.js', import.meta.url), 'utf8');

function functionSource(source, name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end);
}

test('Home clock skips hidden Home layout work but updates the Settings clock', () => {
    const hiddenCalls = [];
    const hidden = vm.createContext({
        $: () => ({ classList: { contains: () => true } }),
        // Only the cheap re-check that keeps the corner clock hidden, with no time to render
        UI: { isVisible: () => false, updateCornerClock: (...args) => hiddenCalls.push(args) },
        document: { querySelector: () => null },
        Appearance: { now: () => assert.fail('hidden view should not read the clock') }
    });
    vm.runInContext(functionSource(homeSource, 'updateClock'), hidden);
    hidden.updateClock();
    assert.deepEqual(hiddenCalls, [[]], 'no clock value: nothing to render, it can only hide');

    const date = new Date('2026-12-09T12:00:00Z');
    let rendered = null;
    const settings = vm.createContext({
        $: () => ({ classList: { contains: () => true } }),
        UI: { isVisible: () => false, updateCornerClock: value => { rendered = value; } },
        document: { querySelector: () => ({}) },
        Appearance: { now: () => date }
    });
    vm.runInContext(functionSource(homeSource, 'updateClock'), settings);
    settings.updateClock();
    assert.equal(rendered, date);
});

test('visible corner clock keeps ticking with top-row clock off, including under a menu', () => {
    const date = new Date('2026-12-09T12:00:00Z');
    const ticks = [];
    let plates = 0;
    const home = { classList: { contains: name => name === 'clock-hidden' } };
    const ctx = vm.createContext({
        $: id => id === 'home' ? home : assert.fail('hidden top-row clock should not be rendered'),
        document: { hidden: false, querySelector: () => null },
        UI: { isVisible: () => false, updateCornerClock: value => ticks.push(value) },
        Appearance: { now: () => date },
        fitHeaderClock: () => assert.fail('hidden top-row clock should not be measured'),
        updateHeaderPlate: () => { plates++; }
    });
    vm.runInContext(functionSource(homeSource, 'updateClock'), ctx);
    ctx.updateClock();
    date.setMinutes(1);
    ctx.updateClock();
    assert.equal(ticks.length, 2);
    assert.equal(ticks[1].getMinutes(), 1);
    assert.equal(plates, 2);
});

test('clock work stops only when the application itself is backgrounded', () => {
    const ctx = vm.createContext({
        document: { hidden: true },
        $: () => assert.fail('background clock should not read Home layout')
    });
    vm.runInContext(functionSource(homeSource, 'updateClock'), ctx);
    ctx.updateClock();
});

test('installed-app refresh waits until Home is visible and the app is foregrounded', () => {
    let loads = 0;
    const ctx = vm.createContext({
        document: { hidden: false },
        UI: { isVisible: name => name === 'home' },
        window: { Screensaver: { isOpen: () => false } },
        Screensaver: { isOpen: () => false },
        state: { tvMode: false, lastFetch: 1 },
        REFRESH_AFTER_MS: 300000,
        Date: { now: () => 400000 },
        loadApps: () => { loads++; }
    });
    vm.runInContext(functionSource(homeSource, 'refreshAppsIfDue'), ctx);

    ctx.UI.isVisible = () => false;
    ctx.refreshAppsIfDue();
    ctx.UI.isVisible = () => true;
    ctx.document.hidden = true;
    ctx.refreshAppsIfDue();
    assert.equal(loads, 0);

    ctx.document.hidden = false;
    ctx.refreshAppsIfDue();
    assert.equal(loads, 1);
});

test('Home music-bar rendering is skipped when the Home view is hidden', () => {
    const ctx = vm.createContext({
        document: {
            hidden: false,
            getElementById: () => assert.fail('hidden Home music bar should not render')
        },
        window: { UI: { isVisible: () => false } },
        UI: { isVisible: () => false }
    });
    vm.runInContext(functionSource(musicSource, 'renderBar'), ctx);
    ctx.renderBar();
});
