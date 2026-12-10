import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
const start = source.indexOf('    function fitWeatherDetail() {');
const end = source.indexOf('\n    }', start) + '\n    }'.length;
function fit(naturalWidth, columnWidth = 479) {
    const detail = { clientWidth: columnWidth, offsetWidth: columnWidth, style: { fontSize: '18px' },
        get measuredWidth() { return naturalWidth * (parseFloat(this.style.fontSize) || 24) / 24; },
        get scrollWidth() { return Math.max(columnWidth, Math.ceil(this.measuredWidth)); },
        getBoundingClientRect: () => ({ width: columnWidth }) };
    const ctx = vm.createContext({ $: () => detail, getComputedStyle: () => ({ fontSize: '24px' }),
        document: { createRange: () => ({ selectNodeContents() {},
            getBoundingClientRect: () => ({ width: detail.measuredWidth }) }) } });
    vm.runInContext(source.slice(start, end), ctx);
    ctx.fitWeatherDetail();
    return detail;
}

test('short city names retain the larger default size and normal whitespace', () => {
    const detail = fit(300);
    assert.equal(detail.style.fontSize, '');
    assert.equal(detail.style.whiteSpace, '');
});

test('long city lines fit with a rounding margin rather than clipping or widening the column', () => {
    const detail = fit(500);
    assert.ok(parseFloat(detail.style.fontSize) < 24);
    assert.ok(detail.measuredWidth <= detail.clientWidth - 2);
    assert.equal(detail.style.whiteSpace, '');
});

test('extreme city names do not shrink below a readable minimum', () => {
    assert.equal(fit(1000).style.fontSize, '18px');
});
