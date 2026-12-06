import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
const alignSource = source.slice(source.indexOf('    function alignMusicToStats() {'),
    source.indexOf('    function renderSystemStats(snap) {'));

function align(scale, hidden = false) {
    const properties = {};
    const value = {};
    const nodes = {
        home: { style: {
            setProperty(name, value) { properties[name] = value; },
            removeProperty(name) { properties[name] = null; }
        } },
        'home-system': {
            offsetWidth: 600, classList: { contains: () => hidden },
            getBoundingClientRect: () => ({ left: 100 * scale, right: 700 * scale, width: 600 * scale })
        },
        'home-sys-cpu': { getBoundingClientRect: () => ({ left: 124 * scale }) },
        'home-sys-storage': { querySelector: () => value }
    };
    vm.runInNewContext(alignSource + '\nalignMusicToStats();', {
        $: id => nodes[id],
        document: { createRange: () => ({
            selectNodeContents(node) { assert.equal(node, value); },
            getBoundingClientRect: () => ({ right: 680 * scale })
        }) }
    });
    return properties;
}

test('music alignment uses visible resource width without the container padding', () => {
    assert.deepEqual(align(1), { '--music-row-width': '556px', '--music-right': '20px' });
});

test('music alignment converts preview coordinates back to layout pixels', () => {
    assert.deepEqual(align(0.5), align(1));
});

test('music alignment clears resource geometry when the stats are hidden', () => {
    assert.deepEqual(align(1, true), { '--music-row-width': null, '--music-right': null });
});
