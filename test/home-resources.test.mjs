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
function node() {
    return { children: [], attrs: {}, className: '',
        set textContent(value) { this.text = value; this.children = []; },
        get textContent() { return (this.text || '') + this.children.map(child => child.textContent).join(''); },
        appendChild(child) { this.children.push(child); },
        setAttribute(name, value) { this.attrs[name] = value; } };
}
const GB = 1024 ** 3;
function setup(status = 'NORMAL', available = 2 * GB, capacity = 4 * GB,
    memoryAvailable = 768 * 1024 ** 2, memoryTotal = 2 * GB, temperatureC = null) {
    const nodes = Object.fromEntries(['cpu', 'mem', 'storage', 'temp'].map(key => ['home-sys-' + key, node()]));
    const ctx = vm.createContext({
        sysUnavailableLogged: true,
        SYS_ICONS: { CPU: '<rect/>', Memory: '<rect/>', Storage: '<path/>', Temperature: '<path/>' },
        $: id => nodes[id],
        el(tag, cls, text = '') { const value = node(); value.className = cls; value.textContent = text; return value; },
        SystemInfo: { pct: value => Math.round(value * 100) + '%', bytes: value => value / GB + ' GB' }
    });
    for (const name of ['sysLevelClass', 'storageFreeLabel', 'memoryAvailableLabel', 'setSysItem', 'renderSystemStats']) {
        vm.runInContext(functionSource(name), ctx);
    }
    ctx.renderSystemStats({ cpu: { ok: true, value: { load: 0.25, temperatureC } },
        memory: { ok: true, value: { status, availableBytes: memoryAvailable, totalBytes: memoryTotal } },
        storage: { ok: true, value: { units: [{ capacity, availableCapacity: available }] } } });
    return { ctx, nodes };
}

test('Home resources show CPU, available RAM and free storage as numeric values', () => {
    const { nodes } = setup();
    assert.equal(nodes['home-sys-cpu'].textContent, '25 %');
    assert.equal(nodes['home-sys-mem'].textContent, '0.8 GB');
    assert.equal(nodes['home-sys-storage'].textContent, '2 GB');
    assert.equal(nodes['home-sys-mem'].attrs['aria-label'], 'Memory available: 0.8 GB');
    assert.equal(nodes['home-sys-storage'].attrs['aria-label'], 'Storage free: 2 GB');
    assert.equal(nodes['home-sys-mem'].children.length, 2, 'memory has an icon and a numeric value, no status dot');
    assert.equal(nodes['home-sys-cpu'].children[0].attrs['aria-hidden'], 'true');
    assert.match(nodes['home-sys-cpu'].children[0].innerHTML, /<svg/);
});

test('Home shows temperature only when the companion provides a reading', () => {
    const unavailable = setup().nodes['home-sys-temp'];
    assert.equal(unavailable.textContent, '');
    assert.match(unavailable.className, /hidden/);
    const available = setup('NORMAL', 2 * GB, 4 * GB, 768 * 1024 ** 2, 2 * GB, 64.4).nodes['home-sys-temp'];
    assert.equal(available.textContent, '64 °C');
    assert.doesNotMatch(available.className, /hidden/);
    assert.equal(available.attrs['aria-label'], 'Temperature: 64 °C');
});

test('Home free storage always uses GB, including less than one GB', () => {
    assert.equal(setup('NORMAL', 400 * 1024 ** 2).nodes['home-sys-storage'].textContent, '0.4 GB');
    assert.equal(setup('NORMAL', 3.7 * GB).nodes['home-sys-storage'].textContent, '3.7 GB');
    assert.equal(setup('NORMAL', 16.2 * GB, 32 * GB).nodes['home-sys-storage'].textContent, '16 GB');
});

test('resource rows use a simple icon/value table without forced number or unit columns', () => {
    const css = readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');
    const row = css.match(/\.home-sys-item \{([^}]+)\}/)[1];
    const value = css.match(/\.home-sys-value \{([^}]+)\}/)[1];
    assert.match(row, /justify-content: flex-start/);
    assert.match(css, /\.home-sys-icon \{[^}]*flex: none;[^}]*width: 22px/);
    assert.match(value, /text-align: left/);
    assert.match(value, /justify-content: flex-start/);
    assert.match(row, /gap: 18px/);
    assert.match(value, /align-items: center/);
    assert.match(value, /flex: 1 0 auto/);
    assert.doesNotMatch(value, /text-overflow: ellipsis|overflow: hidden/);
    assert.doesNotMatch(css, /\.home-sys-number|\.home-sys-unit/);
    assert.match(css, /\.home-system \{[^}]*width: max-content/);
});

test('available RAM is numeric while its warning color follows a recognized health state', () => {
    for (const [status, cls] of [['NORMAL', 'normal'], ['WARNING', 'warn'],
        ['CRITICAL', 'critical'], ['unexpected', ''], [undefined, '']]) {
        const { nodes } = setup(status === undefined ? null : status);
        const memory = nodes['home-sys-mem'];
        assert.equal(memory.className, 'home-sys-item' + (cls ? ' ' + cls : ''));
        assert.equal(memory.textContent, '0.8 GB');
        assert.equal(memory.children[1].children.length, 0, 'numeric value contains no status dot');
        assert.equal(memory.attrs['aria-label'], 'Memory available: 0.8 GB');
    }
});

test('available RAM uses the same compact GB-only format as storage', () => {
    assert.equal(setup('NORMAL', 2 * GB, 4 * GB, 512 * 1024 ** 2).nodes['home-sys-mem'].textContent, '0.5 GB');
    assert.equal(setup('NORMAL', 2 * GB, 4 * GB, 1536 * 1024 ** 2).nodes['home-sys-mem'].textContent, '1.5 GB');
});

test('zero free space is valid and retains low-storage warning thresholds', () => {
    const { nodes } = setup('NORMAL', 0);
    assert.equal(nodes['home-sys-storage'].textContent, '0 GB');
    assert.match(nodes['home-sys-storage'].className, /critical/);
    assert.match(setup('NORMAL', 400 * 1024 ** 2).nodes['home-sys-storage'].className, /warn/);
});

function position({ scale = 1, drop = 0, hidden = false, right = 1300, header = 291 } = {}) {
    const values = {};
    const home = { clientWidth: 1920, classList: { contains: () => false },
        getBoundingClientRect: () => ({ top: 0, left: 0 }),
        style: { setProperty(key, value) { values[key] = value; }, removeProperty(key) { values[key] = null; } } };
    const ctx = vm.createContext({ document: { hidden: false },
        $: () => ({ offsetHeight: 94, offsetWidth: 110, classList: { contains: () => hidden } }) });
    vm.runInContext(functionSource('positionHomeResources'), ctx);
    ctx.positionHomeResources(home, { top: (106 + drop) * scale, bottom: (header + drop) * scale, right: right * scale }, scale);
    return values;
}

test('resources follow the bottom of the visible header text without including plate padding', () => {
    assert.deepEqual(position(), { '--home-resources-top': '197px' });
    assert.deepEqual(position({ drop: 120 }), { '--home-resources-top': '317px' });
    assert.deepEqual(position({ scale: 0.5 }), position());
    assert.deepEqual(position({ right: 1500 }), position());
});

test('header width never changes resource position and hiding resources clears the vertical guide', () => {
    assert.deepEqual(position({ right: 1900 }), position());
    assert.deepEqual(position({ hidden: true }), { '--home-resources-top': null });
});

test('invalid storage counters and missing readings do not fabricate free space or RAM health', () => {
    for (const free of [-1, Infinity, NaN, 5 * GB]) {
        assert.equal(setup('NORMAL', free).nodes['home-sys-storage'].textContent, 'n/a');
    }
    const { ctx, nodes } = setup();
    ctx.renderSystemStats({ cpu: { ok: false }, memory: { ok: false }, storage: { ok: false } });
    assert.equal(nodes['home-sys-cpu'].textContent, 'n/a');
    assert.equal(nodes['home-sys-storage'].textContent, 'n/a');
    assert.equal(nodes['home-sys-mem'].textContent, 'n/a');
    assert.equal(nodes['home-sys-mem'].attrs['aria-label'], 'Memory available: n/a');
});
