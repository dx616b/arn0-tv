import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/ui.js', import.meta.url), 'utf8');
const start = source.indexOf('    function updateCornerClock(now) {');
const clockSource = source.slice(start, source.indexOf('\n    /*', start));
const fitSource = source.slice(source.indexOf('    function fitCornerClock(corner, inSettings) {'), start);
const appearanceSource = fs.readFileSync(new URL('../src/js/appearance.js', import.meta.url), 'utf8');
const renderSource = appearanceSource.slice(appearanceSource.indexOf('    function renderClock(face, d) {'),
    appearanceSource.indexOf('    function resolveFocus(p) {'));

function setup({ homeVisible = true, inSettings = false, headerClock = true, showDate = true } = {}) {
    function node(hidden = false) {
        const classes = new Set(hidden ? ['hidden'] : []);
        return {
            textContent: '',
            style: { removeProperty() {} },
            classList: {
                contains: (name) => classes.has(name),
                toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }
            }
        };
    }
    const nodes = {
        stage: node(), home: node(!homeVisible), 'corner-clock': node(true),
        'corner-time-main': node(), 'corner-time-suffix': node(), 'corner-date': node()
    };
    const selectors = {
        '.clock-time-main': 'corner-time-main', '.clock-suffix': 'corner-time-suffix', '.clock-date': 'corner-date'
    };
    nodes['corner-clock'].querySelector = (selector) => nodes[selectors[selector]];
    const prefs = { homeHeader: { clock: { visible: headerClock } }, appearance: { showDate } };
    const now = new Date('2026-12-06T22:24:00Z');
    const calls = [];
    const context = {
        current: inSettings ? 'screensaver-settings' : 'home',
        $: (id) => nodes[id],
        fitCornerClock: () => {},
        Prefs: { get: () => prefs },
        document: {
            querySelector: () => inSettings ? {} : null,
            getElementById: (id) => nodes[id]
        },
        Appearance: {
            now: () => now,
            time(d) { calls.push(d); return { time: '10:24', suffix: 'PM' }; },
            date: () => 'Sunday 6 December'
        }
    };
    context.prefs = () => prefs.appearance;
    context.now = context.Appearance.now;
    context.time = context.Appearance.time;
    context.date = context.Appearance.date;
    vm.runInNewContext(renderSource + '\nAppearance.renderClock = renderClock;\n' +
        clockSource + '\nthis.update = updateCornerClock;', context);
    return { ...context, nodes, prefs, now, calls };
}

function visible(ctx) { return !ctx.nodes['corner-clock'].classList.contains('hidden'); }

test('Home shows the corner clock only when the header clock is disabled', () => {
    const header = setup();
    header.update();
    assert.equal(visible(header), false);
    const corner = setup({ headerClock: false });
    corner.update();
    assert.equal(visible(corner), true);
    assert.equal(corner.nodes['corner-time-main'].textContent, '10:24');
    assert.equal(corner.nodes['corner-date'].textContent, 'Sunday 6 December');
});

test('Settings always shows the corner clock regardless of header selection', () => {
    for (const headerClock of [true, false]) {
        const ctx = setup({ homeVisible: false, inSettings: true, headerClock });
        ctx.update();
        assert.equal(visible(ctx), true);
    }
});

test('other views do not acquire a corner clock when Home clock is disabled', () => {
    const ctx = setup({ homeVisible: false, headerClock: false });
    ctx.update();
    assert.equal(visible(ctx), false);
});

test('switching the header clock back on immediately removes the duplicate', () => {
    const ctx = setup({ headerClock: false });
    ctx.update();
    assert.equal(visible(ctx), true);
    ctx.prefs.homeHeader.clock.visible = true;
    ctx.update();
    assert.equal(visible(ctx), false);
});

test('corner clock shares the same instant, formatter, and suffix as Home', () => {
    const ctx = setup({ headerClock: false });
    const tick = new Date('2026-12-06T23:00:00Z');
    ctx.update(tick);
    assert.equal(ctx.calls[0], tick);
    assert.equal(ctx.nodes['corner-time-suffix'].textContent, 'PM');
});

test('date visibility follows the existing Date setting', () => {
    const ctx = setup({ headerClock: false, showDate: false });
    ctx.update();
    assert.equal(ctx.nodes['corner-date'].classList.contains('hidden'), true);
    ctx.prefs.appearance.showDate = true;
    ctx.update();
    assert.equal(ctx.nodes['corner-date'].classList.contains('hidden'), false);
});

test('older preferences without a clock entry keep the default Home clock', () => {
    const ctx = setup();
    delete ctx.prefs.homeHeader.clock;
    ctx.update();
    assert.equal(visible(ctx), false);
});

test('corner sizing keeps separate Home and Settings scales independent of resource/music positions', () => {
    for (const stageScale of [0.5, 1]) {
        for (const musicTop of [32, 68]) {
            const properties = {};
            const meta = { minHeight: '51px' };
            const nodes = {
                'home-system': { top: '254px' },
                'music-bar': { top: musicTop + 'px', querySelector: () => meta },
                stage: { offsetHeight: 1080, getBoundingClientRect: () => ({ height: 1080 * stageScale }) }
            };
            const face = {
                querySelector: () => null,
                getBoundingClientRect: () => ({ height: 200 * stageScale })
            };
            const corner = {
                style: { setProperty: (name, value) => { properties[name] = value; } },
                querySelector: () => face
            };
            for (const inSettings of [false, true]) {
                vm.runInNewContext(fitSource + '\nfitCornerClock(corner, inSettings);', {
                    $: (id) => nodes[id], getComputedStyle: (node) => node, corner, inSettings
                });
                assert.equal(corner.style.top, (inSettings ? 16 : musicTop) + 'px');
                const targetHeight = 87 * (inSettings ? 1.288 : 1.25);
                assert.equal(corner.style.height, targetHeight + 'px');
                assert.equal(Number(properties['--corner-clock-scale']), targetHeight / 200);
            }
        }
    }
});
