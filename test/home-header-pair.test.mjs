import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../src/css/style.css', import.meta.url), 'utf8');

function functionSource(name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.ok(start >= 0, name);
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    return source.slice(start, end);
}

test('header pair shifts both contents equally so their inner gaps to the fixed divider match', () => {
    const ctx = vm.createContext({});
    vm.runInContext(functionSource('symmetricHeaderShift'), ctx);
    const shift = ctx.symmetricHeaderShift(30, 70);
    assert.equal(shift, -20);
    assert.equal(30 - shift, 70 + shift, 'the resulting inner gaps match without moving the divider');
});

test('the header pair measures content and shifts children, leaving the divider in place', () => {
    assert.match(source, /function fitHeaderPair\(\)[\s\S]*?headerContentBounds\(zones\[0\]\)[\s\S]*?headerContentBounds\(zones\[1\]\)[\s\S]*?symmetricHeaderShift[\s\S]*?zones\.forEach/);
    assert.match(css, /#home\.header-pair \.clock-main > \*,\s*#home\.header-pair \.home-weather > \* \{\s*transform: translateX\(var\(--home-zone-content-shift-x, 0px\)\);/);
    assert.match(css, /#home \.home-weather \{\s*transform: translateY\(-8px\);/);
});
