import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
const plateSource = source.slice(source.indexOf('    function updateHeaderPlate() {'),
    source.indexOf('    function updateClock() {'));

function measure({ clockHidden = false, weatherHidden = false, withWeather = true,
    scale = 1, scaleY = scale, width = 1680, clockContent = [], weatherContent = [] } = {}) {
    const properties = {};
    function rect([left, top, width, height]) {
        return {
            left: 120 + left * scale, top: 88 + top * scaleY,
            right: 120 + (left + width) * scale, bottom: 88 + (top + height) * scaleY,
            width: width * scale, height: height * scaleY
        };
    }
    function element(children, options = {}) {
        return {
            nodeType: 1, localName: options.svg ? 'svg' : 'div',
            childNodes: children, visibility: options.visibility || 'visible',
            getClientRects: () => options.hidden ? [] : [{}],
            getBoundingClientRect: () => rect(options.rect || [0, 0, 0, 0])
        };
    }
    function content(item) {
        if (item.children) return element(item.children.map(content), item);
        if (item.svg) return element([], item);
        return { nodeType: 3, textContent: item.text || 'Content', rect: rect(item.rect) };
    }
    const main = element(clockContent.map(content));
    const weather = element(weatherContent.map(content));
    weather.classList = { contains: () => weatherHidden };
    const clock = {
        offsetWidth: width, offsetHeight: 240,
        getBoundingClientRect: () => rect([0, 0, width, 240]),
        classList: { contains: () => withWeather },
        style: { setProperty: (name, value) => { properties[name] = value; } }
    };
    const home = {
        classList: { contains: () => clockHidden },
        querySelector: (selector) => selector === '.clock' ? clock : main
    };
    const nodes = { home, 'home-weather': weather };
    const sandbox = {
        positionHomeResources() {},
        $: (id) => nodes[id],
        getComputedStyle: (node) => ({ visibility: node.visibility }),
        document: {
            createRange() {
                let selected;
                return {
                    selectNodeContents(node) { selected = node; },
                    getBoundingClientRect() { return selected.rect; }
                };
            }
        }
    };
    vm.runInNewContext(plateSource + '\nupdateHeaderPlate();', sandbox);
    return properties;
}

function geometry(properties) {
    return ['left', 'top', 'width', 'height'].map((name) =>
        parseFloat(properties['--header-plate-' + name]));
}

const time = { rect: [650, 18, 380, 132] };
const date = { rect: [670, 160, 340, 40] };
const forecast = { rect: [950, 30, 500, 220] };

test('clock alone gets a content-sized plate instead of the 1680px slot', () => {
    const properties = measure({ clockContent: [time, date], weatherHidden: true });
    assert.equal(properties['--header-plate-display'], 'block');
    assert.deepEqual(geometry(properties), [626, 0, 428, 218]);
});

test('weather alone excludes hidden clock content and includes icons', () => {
    const properties = measure({ clockHidden: true, clockContent: [time, date], weatherContent: [
        { rect: [700, 40, 100, 36] },
        { svg: true, rect: [660, 30, 32, 36] }
    ] });
    assert.deepEqual(geometry(properties), [636, 12, 188, 82]);
});

test('clock and weather share the union of their actual content bounds', () => {
    const properties = measure({ clockContent: [time, date], weatherContent: [forecast] });
    assert.deepEqual(geometry(properties), [626, 0, 848, 268]);
});

test('larger clocks and forecasts overflowing their slots expand the same plate', () => {
    const properties = measure({ width: 993.6, clockContent: [
        { rect: [-30, 18, 600, 170] }, date
    ], weatherContent: [{ rect: [600, 30, 550, 280] }] });
    assert.deepEqual(geometry(properties), [-54, 0, 1228, 328]);
});

test('reordered or optically translated content determines the plate position', () => {
    const properties = measure({ clockContent: [{ rect: [1000, 18, 380, 132] }],
        weatherContent: [{ rect: [350, 18, 500, 220] }] });
    assert.deepEqual(geometry(properties), [326, 0, 1078, 256]);
});

test('stage scaling does not change plate layout coordinates or padding', () => {
    const input = { clockContent: [time, date], weatherContent: [forecast] };
    assert.deepEqual(geometry(measure({ ...input, scale: 0.5, scaleY: 0.75 })),
        geometry(measure(input)));
});

test('hidden dates and empty layout space do not enlarge the plate', () => {
    const properties = measure({ withWeather: false, clockContent: [time,
        { hidden: true, children: [{ rect: [0, 0, 1600, 300] }] },
        { visibility: 'hidden', children: [date] },
        { text: '  \n ', rect: [0, 0, 1680, 300] }
    ], weatherContent: [forecast] });
    assert.deepEqual(geometry(properties), [626, 0, 428, 168]);
});

test('no visible clock or weather removes the shared plate', () => {
    const properties = measure({ clockHidden: true, weatherHidden: true,
        clockContent: [time], weatherContent: [forecast] });
    assert.equal(properties['--header-plate-display'], 'none');
    assert.equal(properties['--header-plate-width'], undefined);
});

test('hidden Home defers measurement until it has layout dimensions', () => {
    assert.deepEqual(measure({ width: 0, clockContent: [time] }), {});
});
