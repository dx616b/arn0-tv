import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/js/settings-system.js', import.meta.url), 'utf8');
const noteSource = source.slice(source.indexOf('    function sourceNote(snap) {'), source.indexOf('    function render(snap) {'));
const context = {};
vm.runInNewContext(noteSource + '\nthis.note = sourceNote;', context);

test('resource details identifies Vetro readings separately from TV fallbacks', () => {
    assert.match(context.note({ vetroResources: {} }), /^Source: Vetro\./);
    assert.match(context.note({ vetroResources: null, vetroError: 'local-service-unreachable' }),
        /Source: TV fallback.*bridge is not reachable on port 8123/);
});

test('resource details distinguishes service startup, HTTP timeout and discovery errors', () => {
    assert.match(context.note({ vetroError: 'service-start-notfounderror' }), /bridge could not start.*notfounderror/);
    assert.match(context.note({ vetroError: 'local-service-timeout' }), /bridge request timed out/);
    assert.match(context.note({ vetroError: 'discovery-timeout' }), /Vetro port discovery timed out/);
    assert.match(context.note({ vetroError: 'p9005-http-403' }), /Vetro unavailable.*p9005-http-403/);
});

test('resource details bounds and sanitizes unexpected diagnostic reasons', () => {
    const note = context.note({ vetroError: '<invalid>\n' + 'x'.repeat(500) });
    assert.equal(note.includes('<'), false);
    assert.equal(note.includes('\n'), false);
    assert.ok(note.length < 150);
});
