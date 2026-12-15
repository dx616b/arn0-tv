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
const scrollStart = source.indexOf('    function nextDetailScrollTop(');
const scrollEnd = source.indexOf('\n    function metricCard(', scrollStart);
const processNameStart = source.indexOf('    function processDisplayName(');
const processNameEnd = source.indexOf('\n    function renderProcesses(', processNameStart);
const scrollBody = { scrollTop: 0, clientHeight: 600, scrollHeight: 1200, scrollTo(options) { this.scrollRequest = options; } };
const context = { DETAIL_SCROLL_STEP: 120, $: () => scrollBody };
vm.runInNewContext(source.slice(ramStart, ramEnd) + '\nthis.ramUsage = ramUsage;', context);
vm.runInNewContext(source.slice(scrollStart, scrollEnd) +
    '\nthis.nextDetailScrollTop = nextDetailScrollTop; this.scrollDetails = scrollDetails;', context);
vm.runInNewContext(source.slice(processNameStart, processNameEnd) +
    '\nthis.processDisplayName = processDisplayName; this.rankVetroProcesses = rankVetroProcesses;', context);
vm.runInNewContext(pureSource, context);

test('resource details identifies the Arn0+ companion and never requires Vetro', () => {
    assert.equal(context.sourceNote({ ok: true }), 'Source: Arn0+ companion.');
    assert.match(context.sourceNote({ ok: false, error: 'companion-unreachable' }), /not reachable on port 8123/);
    assert.match(context.sourceNote({ ok: false, error: 'system-http-404' }), /older than this page/);
    assert.doesNotMatch(source, /includeVetro|vetroResources|Connecting to the Vetro/);
    assert.match(source, /cpuThermal\.classList\.toggle\('hidden', !temperature\)/);
    assert.match(source, /cpuUptime/);
    assert.match(source, /SystemInfo\.localSystemStats\(\)/);
    assert.match(source, /for \(var index = 0; index < 5; index\+\+\)/);
    assert.match(source, /entry\.cpuPercent/);
    const css = readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
    assert.match(css, /\.resource-process \{[^}]*grid-template-columns: 32px minmax\(0, 1fr\) minmax\(132px, auto\) 72px/);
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

test('Resource Details remote scrolling advances smoothly and clamps to the content bounds', () => {
    assert.equal(context.nextDetailScrollTop(0, 600, 1200, -1), 0);
    assert.equal(context.nextDetailScrollTop(0, 600, 1200, 1), 120);
    assert.equal(context.nextDetailScrollTop(590, 600, 1200, 1), 600);
    context.scrollDetails(1);
    assert.deepEqual(JSON.parse(JSON.stringify(scrollBody.scrollRequest)), { top: 120, behavior: 'smooth' });
    const css = readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
    assert.match(css, /#system-info-refresh \{[^}]*position: sticky/);
    assert.doesNotMatch(css.match(/#system-info-body \.resource-toolbar \{([^}]+)\}/)[1], /background:|position: sticky/);
    assert.match(source, /key === KEY\.UP \|\| key === KEY\.DOWN/);
});

test('process names map to unique installed app names when the truncated ID matches', () => {
    const apps = [
        { id: 'kBn5NKgoTy.Launcher', name: 'Arn0+ Secondary' },
        { id: 'kBn5NKgoTy.svc', name: 'Arn0+ Companion' },
        { id: 'com.samsung.rscmgr', name: 'Resource Manager' }
    ];
    assert.equal(context.processDisplayName({ name: 'kBn5NKgoTy.Laun' }, apps), 'Arn0+ Secondary');
    assert.equal(context.processDisplayName({ name: 'kBn5NKgoTy.svc' }, apps), 'Arn0+ Companion');
    assert.equal(context.processDisplayName({ name: 'video-player', appId: 'com.samsung.rscmgr' }, apps), 'Resource Manager');
    assert.equal(context.processDisplayName({ name: 'rscmgr-service' }, apps), 'rscmgr-service');
    assert.equal(context.processDisplayName({ name: 'kBn5NKgoTy.Laun' }, [
        { id: 'kBn5NKgoTy.Launcher', name: 'First' },
        { id: 'kBn5NKgoTy.LauncherPreview', name: 'Second' }
    ]), 'kBn5NKgoTy.Laun', 'ambiguous prefixes stay as raw process names');
});

test('Vetro process rankings aggregate process memory and CPU by app ID', () => {
    const result = JSON.parse(JSON.stringify(context.rankVetroProcesses({
        totalMemoryBytes: 1000,
        processes: [
            { name: 'video-main', appId: 'Samsung.Video', rssBytes: 200, cpuPercent: 12 },
            { name: 'video-worker', appId: 'Samsung.Video', rssBytes: 100, cpuPercent: 8 },
            { name: 'system-daemon', appId: null, rssBytes: 500, cpuPercent: null }
        ]
    })));
    assert.deepEqual(result, {
        totalMemoryBytes: 1000,
        topByRss: [
            { name: 'system-daemon', appId: null, rssBytes: 500, cpuPercent: null },
            { name: 'video-main', appId: 'Samsung.Video', rssBytes: 300, cpuPercent: 20 }
        ],
        topByCpu: [
            { name: 'video-main', appId: 'Samsung.Video', rssBytes: 300, cpuPercent: 20 }
        ],
        cpuIntervalAvailable: true
    });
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
        interfaces: ['eth0'], active: [{ name: 'eth0', rx: 1500, tx: 3000 }],
        perInterface: [{ name: 'eth0', rx: 1500, tx: 3000 }], rx: 1500, tx: 3000
    });
    assert.deepEqual(JSON.parse(JSON.stringify(context.networkRates(current, null, 0))),
        { interfaces: ['eth0'], active: [], rx: null, tx: null });
});

test('Resource details offers Manage apps that needs Vetro and the Shard, and never lists protected apps', async () => {
    const { readFileSync } = await import('node:fs');
    const ui = readFileSync(new URL('../src/js/settings-system.js', import.meta.url), 'utf8');
    const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
    assert.match(html, /id="system-info-apps"/);
    assert.match(ui, /function controllable\(id\)[\s\S]*ownAppId\(\)[\s\S]*arn0\|vetro/);
    assert.match(ui, /shard-outdated/);
    assert.match(ui, /'restart'[\s\S]*'stop'[\s\S]*'start'/);
});
