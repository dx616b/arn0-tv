import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/home.js', import.meta.url), 'utf8');
function fn(name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    return source.slice(start, end);
}

function backgrounds(mode) {
    const ctx = vm.createContext({ Prefs: { get: () => ({ appearance: { iconBg: mode } }) } });
    for (const name of ['hexToRgba', 'iconBgBoost', 'glassBg']) vm.runInContext(fn(name), ctx);
    return ctx;
}

test('icon background modes preserve their intended opacity levels', () => {
    assert.equal(backgrounds('off').glassBg('#123456'), 'rgba(18,52,86,0.46)');
    assert.equal(backgrounds('subtle').glassBg('#123456'), 'rgba(18,52,86,0.66)');
    assert.equal(backgrounds('solid').glassBg('#123456'), 'rgba(18,52,86,1)');
});
