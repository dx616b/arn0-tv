import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
const fitSource = source.slice(source.indexOf('    function fitHeaderClock() {'),
    source.indexOf('    function updateClock() {'));

function fit({ pair = true, scale = 1, timeWidth = 350, dateWidth = 350 } = {}) {
    function text(width, size) {
        return { width, size, style: { fontSize: '99px' } };
    }
    const nodes = {
        home: { classList: { contains: () => pair } },
        time: text(timeWidth, 156),
        'time-suffix': text(60, 50),
        date: text(dateWidth, 38),
        'home-clock': {
            offsetWidth: 480, clientWidth: 480,
            getBoundingClientRect: () => ({ width: 480 * scale })
        }
    };
    const sandbox = {
        $: (id) => nodes[id],
        getComputedStyle: (node) => ({ fontSize: node.style.fontSize || node.size + 'px' }),
        document: {
            createRange() {
                let selected;
                return {
                    selectNodeContents(node) { selected = node; },
                    getBoundingClientRect() { return { width: selected.width * scale }; }
                };
            }
        }
    };
    vm.runInNewContext(fitSource + '\nfitHeaderClock();', sandbox);
    return nodes;
}

test('header clock preserves sizes when the time and date fit', () => {
    const nodes = fit();
    assert.equal(nodes.time.style.fontSize, '');
    assert.equal(nodes.date.style.fontSize, '');
});

test('wide time and long date fit independently with clearance for the divider', () => {
    const nodes = fit({ timeWidth: 520, dateWidth: 477 });
    assert.equal(nodes.time.style.fontSize, '124px');
    assert.equal(nodes['time-suffix'].style.fontSize, '40px');
    assert.equal(nodes.date.style.fontSize, '33px');
});

test('header fitting converts scaled browser measurements back to layout pixels', () => {
    const nodes = fit({ scale: 2 / 3, timeWidth: 520, dateWidth: 477 });
    assert.equal(nodes.time.style.fontSize, '124px');
    assert.equal(nodes.date.style.fontSize, '33px');
});

test('leaving the clock/weather pair clears fitted sizes', () => {
    const nodes = fit({ pair: false });
    assert.equal(nodes.time.style.fontSize, '');
    assert.equal(nodes['time-suffix'].style.fontSize, '');
    assert.equal(nodes.date.style.fontSize, '');
});
