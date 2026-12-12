import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/js/settings-system.js', import.meta.url), 'utf8');
const noteStart = source.indexOf('    function sourceNote(result) {');
const noteEnd = source.indexOf('\n    function corePercentages', noteStart);
const pureSource = source.slice(noteStart, noteEnd) + '\n' +
    source.slice(source.indexOf('    function corePercentages'), source.indexOf('    function render(payload)')) +
    '\nthis.sourceNote = sourceNote; this.corePercentages = corePercentages; this.networkRates = networkRates;';
const ramStart = source.indexOf('    function ramUsage(memory) {');
const ramEnd = source.indexOf('\n    var metrics', ramStart);
const context = {};
vm.runInNewContext(source.slice(ramStart, ramEnd) + '\nthis.ramUsage = ramUsage;', context);
vm.runInNewContext(pureSource, context);

test('resource details identifies the Arn0+ companion and never requires Vetro', () => {
    assert.equal(context.sourceNote({ ok: true }), 'Source: Arn0+ companion.');
    assert.match(context.sourceNote({ ok: false, error: 'companion-unreachable' }), /not reachable on port 8123/);
    assert.match(context.sourceNote({ ok: false, error: 'system-http-404' }), /older than this page/);
    assert.doesNotMatch(source, /includeVetro|vetroResources|Connecting to the Vetro/);
    assert.match(source, /cpuThermal\.classList\.toggle\('hidden', !temperature\)/);
    assert.match(source, /cpuUptime/);
    assert.match(source, /SystemInfo\.localSystemStats\(\)/);
    const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
    assert.ok(html.indexOf('id="system-info-note"') < html.indexOf('id="system-info-updated"'));
    assert.match(html, /system-info-panels[\s\S]*system-info-note[\s\S]*system-info-updated/);
});

test('resource details reports used RAM bytes and percentage, rejecting invalid counters', () => {
    const ram = context.ramUsage({ totalBytes: 1000, availableBytes: 400 });
    assert.equal(ram.usedBytes, 600);
    assert.equal(ram.usedPercent, 60);
    assert.equal(context.ramUsage({ totalBytes: 1000, availableBytes: 1200 }), null);
    assert.match(source, /Used RAM/);
    assert.match(source, /RAM usage/);
    assert.doesNotMatch(source, /Available RAM/);
});

test('per-core CPU percentages are derived from two companion counter samples', () => {
    const previous = [{ name: 'cpu0', counters: [100, 0, 0, 900, 0, 0, 0, 0] }];
    const current = [{ name: 'cpu0', counters: [200, 0, 0, 1000, 0, 0, 0, 0] }];
    assert.equal(context.corePercentages(current, previous)[0].percent, 50);
    assert.equal(context.corePercentages(current, [])[0].percent, null);
});

test('network throughput is calculated from interface counter deltas, excluding loopback', () => {
    const previous = [
        { name: 'lo', rxBytes: 1000, txBytes: 2000 },
        { name: 'eth0', rxBytes: 10000, txBytes: 20000 }
    ];
    const current = [
        { name: 'lo', rxBytes: 9000, txBytes: 8000 },
        { name: 'eth0', rxBytes: 13000, txBytes: 26000 }
    ];
    assert.deepEqual(JSON.parse(JSON.stringify(context.networkRates(current, previous, 2000))), {
        interfaces: ['eth0'], rx: 1500, tx: 3000
    });
    assert.deepEqual(JSON.parse(JSON.stringify(context.networkRates(current, null, 0))),
        { interfaces: ['eth0'], rx: null, tx: null });
});
