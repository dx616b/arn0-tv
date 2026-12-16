import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
function functionSource(name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    return source.slice(start, end);
}

function prune(prefs) {
    let saves = 0;
    const context = vm.createContext({ Prefs: { get: () => prefs, save: () => { saves++; } } });
    vm.runInContext(functionSource('pruneAppReferences'), context);
    return { run: ids => context.pruneAppReferences(ids.map(id => ({ id }))), saves: () => saves };
}

test('successful app refresh prunes missing IDs without remapping a replacement', () => {
    const prefs = {
        includedAppIds: ['old.moonlight', 'other.keep'],
        home: [{ id: 'old.moonlight', label: 'Moonlight' }, { id: 'other.keep', label: 'Keep' },
            { action: 'tvsettings' }, { hdmi: 1, label: 'HDMI 1' }],
        inputs: [{ app: true, id: 'old.moonlight' }, { app: true, id: 'other.keep' },
            { app: true, usb: 2, id: 'arn0:usb:2' }, { hdmi: 1, label: 'HDMI 1' }],
        quickPicks: [{ type: 'app', id: 'old.moonlight' }, { type: 'app', id: 'other.keep' },
            { type: 'radio', id: 'station-1' }]
    };
    const f = prune(prefs);
    assert.equal(f.run(['new.moonlight', 'other.keep']), true);
    assert.deepEqual(prefs.includedAppIds, ['other.keep']);
    assert.deepEqual(prefs.home.map(x => x.id || x.action || x.hdmi), ['other.keep', 'tvsettings', 1]);
    assert.deepEqual(prefs.inputs.map(x => x.id || x.hdmi), ['other.keep', 'arn0:usb:2', 1]);
    assert.deepEqual(prefs.quickPicks.map(x => x.id), ['other.keep', 'station-1']);
    assert.equal(f.saves(), 1);
});

test('same-name app versions are visibly distinguished by version or exact ID', () => {
    const context = vm.createContext({});
    vm.runInContext(functionSource('disambiguateAppLabels'), context);
    const items = [
        { id: 'one.Moonlight', label: 'Moonlight', version: '2.4.0' },
        { id: 'two.Moonlight', label: 'Moonlight', version: '3.0.0' },
        { id: 'three.Moonlight', label: 'Moonlight', version: '' },
        { id: 'four.Moonlight', label: 'Moonlight', version: '2.4.0' }
    ];
    context.disambiguateAppLabels(items);
    assert.deepEqual(items.map(item => item.label), [
        'Moonlight · 2.4.0 · one.Moonlight', 'Moonlight · 3.0.0',
        'Moonlight · three.Moonlight', 'Moonlight · 2.4.0 · four.Moonlight'
    ]);
});

test('toggle inclusion is keyed by exact ID, not app name', () => {
    const prefs = { includedAppIds: ['MoonlightV1.App'] };
    let saves = 0;
    const grid = { children: [] };
    const context = vm.createContext({ Prefs: { get: () => prefs, save: () => { saves++; } },
        UI: { toast: () => {}, children: () => grid.children, focusOn: () => {} },
        $: () => grid, renderAll: () => {}, log: () => {}, allGridSignature: null });
    vm.runInContext(functionSource('includedAppIds') + functionSource('toggleIncludedApp'), context);
    context.toggleIncludedApp({ id: 'MoonlightV2.App', label: 'Moonlight' });
    assert.deepEqual(prefs.includedAppIds, ['MoonlightV1.App', 'MoonlightV2.App']);
    context.toggleIncludedApp({ id: 'MoonlightV1.App', label: 'Moonlight' });
    assert.deepEqual(prefs.includedAppIds, ['MoonlightV2.App']);
    assert.equal(saves, 2);
});

test('refresh does not alter exact-ID selections while their IDs remain installed', () => {
    const prefs = {
        includedAppIds: ['app.one'],
        home: [{ id: 'app.one', label: 'App' }],
        inputs: [{ app: true, id: 'app.one' }],
        quickPicks: [{ type: 'app', id: 'app.one' }]
    };
    const f = prune(prefs);
    assert.equal(f.run(['app.one']), false);
    assert.deepEqual(prefs.includedAppIds, ['app.one']);
    assert.equal(f.saves(), 0);
});
