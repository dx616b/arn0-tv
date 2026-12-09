import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/settings-music-pickers.js', import.meta.url), 'utf8');
function functionSource(name) {
    const start = source.indexOf('    function ' + name + '(');
    const end = source.indexOf('\n    }', start) + '\n    }'.length;
    return source.slice(start, end);
}
function setup() {
    let nodes = [];
    let focused = null;
    const list = { scrollTop: 0, querySelectorAll: () => nodes, querySelector: () => nodes[0] || null };
    const ctx = vm.createContext({
        browserRequest: 0, pick: { title: 'Parent', entries: [], mode: 'nav', stack: [] },
        clearFocusPlay() {}, document: { querySelector: () => focused },
        $: () => list,
        paintPick() { nodes = ctx.pick.entries.map(entry => ({ _item: entry })); },
        UI: { current: () => 'music-pick', refreshHints() {}, refresh() {},
            focusOn(node) { focused = node; list.scrollTop = 999; } }
    });
    for (const name of ['openMusicPick', 'popOrBack']) vm.runInContext(functionSource(name), ctx);
    return { ctx, list, focused: () => focused };
}

test('new submenus and replacement pages reset both focus and scroll to the first row', () => {
    const f = setup();
    f.ctx.openMusicPick('Parent', [{ label: 'One' }, { label: 'Two' }]);
    f.list.scrollTop = 700;
    f.ctx.openMusicPick('Submenu', [{ label: 'First' }, { label: 'Second' }], { push: true });
    assert.equal(f.focused()._item.label, 'First');
    assert.equal(f.list.scrollTop, 0);
    f.ctx.openMusicPick('Next page', [{ label: 'Page first' }], { replace: true });
    assert.equal(f.focused()._item.label, 'Page first');
    assert.equal(f.list.scrollTop, 0);
});

test('Back restores the parent row and scroll even for entries without an ID', () => {
    const f = setup();
    f.ctx.openMusicPick('Parent', [{ label: 'One' }, { label: 'Countries' }, { label: 'Genres' }]);
    f.ctx.UI.focusOn(f.list.querySelectorAll()[2]);
    f.list.scrollTop = 480;
    f.ctx.openMusicPick('Genres', [{ label: 'Jazz' }], { push: true });
    assert.equal(f.ctx.popOrBack(), true);
    assert.equal(f.ctx.pick.title, 'Parent');
    assert.equal(f.focused()._item.label, 'Genres');
    assert.equal(f.list.scrollTop, 480);
});
