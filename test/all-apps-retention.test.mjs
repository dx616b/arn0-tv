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
function setup(count = 20) {
    const items = Array.from({ length: count }, (_, i) => ({ kind: 'app', id: 'app' + i, label: 'App ' + i, iconPath: '/icons/' + i + '.png' }));
    const grid = { children: [], _pos: 0, appendChild(node) { this.children.push(node); },
        set innerHTML(value) { assert.equal(value, ''); this.children = []; } };
    const label = {};
    let builds = 0;
    let loads = 0;
    let resets = 0;
    let boost = 0;
    let cols = 5;
    const ctx = vm.createContext({ allGridSignature: null, GRID_COLS: 5, state: { apps: [], showHiddenApps: false },
        $: id => id === 'all-grid' ? grid : label,
        Appearance: { gridCols: () => cols }, iconBgBoost: () => boost,
        allAppItems: () => ({ items: items.slice(), appCount: items.length }),
        allAppsModeItem: hiddenMode => ({ kind: 'all-apps-mode', hiddenMode }),
        allAppsModeTile: item => ({ _item: item }),
        appTile(item, deferred) {
            assert.equal(deferred, true);
            builds++;
            return { _item: item, _loadIcon: item.kind === 'all-apps-mode' ? null : () => loads++ };
        },
        UI: { children: node => node.children, resetScroll: node => { resets++; node._pos = 0; } } });
    ctx.window = ctx;
    for (const name of ['renderAll', 'warmAllIcons']) vm.runInContext(fn(name), ctx);
    return { ctx, grid, items, label, builds: () => builds, loads: () => loads, resets: () => resets,
        boost: value => { boost = value; }, cols: value => { cols = value; } };
}

test('reopening unchanged All apps retains its tiles, loaded images and scroll position', () => {
    const f = setup();
    f.ctx.renderAll();
    f.ctx.warmAllIcons(f.grid.children[0]);
    const first = f.grid.children[0];
    first.loadedImage = { ready: true };
    f.grid._pos = -400;
    f.ctx.renderAll();
    f.ctx.warmAllIcons(first);
    assert.equal(f.grid.children[0], first);
    assert.equal(f.grid.children[0].loadedImage.ready, true);
    assert.equal(f.grid.children.length, 21, 'the app grid has one mode-switch tile');
    assert.equal(f.grid._pos, -400);
    assert.equal(f.builds(), 20, 'app tiles are not rebuilt when the grid is unchanged');
    assert.equal(f.resets(), 1);
    assert.equal(f.loads(), 10, 'cached nearby tiles are not loaded again');
});

test('retained All apps still lazy-loads previously unvisited rows', () => {
    const f = setup(60);
    f.ctx.renderAll();f.ctx.warmAllIcons(f.grid.children[0]);
    assert.equal(f.loads(), 10);
    f.ctx.renderAll();f.ctx.warmAllIcons(f.grid.children[30]);
    assert.equal(f.loads(), 20, 'only the newly reached row and its neighbour are loaded');
});

test('catalogue and appearance changes invalidate the retained grid', () => {
    const f = setup(2);
    f.ctx.renderAll();
    let first = f.grid.children[0];
    f.items[0].label = 'Renamed';f.ctx.renderAll();
    assert.notEqual(f.grid.children[0], first);first = f.grid.children[0];
    f.items[0].iconPath = '/icons/updated.png';f.ctx.renderAll();
    assert.notEqual(f.grid.children[0], first);first = f.grid.children[0];
    f.items[0].version = '2.0';f.ctx.renderAll();
    assert.notEqual(f.grid.children[0], first);first = f.grid.children[0];
    f.boost(0.4);f.ctx.renderAll();
    assert.notEqual(f.grid.children[0], first);first = f.grid.children[0];
    f.cols(6);f.ctx.renderAll();
    assert.notEqual(f.grid.children[0], first);
    f.items.pop();f.ctx.renderAll();
    assert.equal(f.label.textContent, '1 apps');
});

test('app updates invalidate processed icons even when the icon path is unchanged', () => {
    const old = { id: 'app1', name: 'App', show: true, iconPath: '/icons/app.png', version: '1.0' };
    let repaints = 0;
    const ctx = vm.createContext({ state: { apps: [old], appsSig: null },
        iconCache: { 'app1|1.0|/icons/app.png': 'old-processed-image' },
        iconCacheKey: (item, path) => `${item.id}|${item.version || ''}|${path || ''}`,
        renderHome: () => repaints++, UI: { isVisible: () => false }, listeners: [] });
    vm.runInContext(fn('setApps'), ctx);
    ctx.setApps([{ ...old, version: '2.0' }]);
    assert.equal(ctx.iconCache['app1|1.0|/icons/app.png'], undefined);
    assert.equal(repaints, 1);
    ctx.iconCache['app1|2.0|/icons/app.png'] = 'updated-processed-image';
    ctx.setApps([{ ...old, version: '2.0' }]);
    assert.equal(ctx.iconCache['app1|2.0|/icons/app.png'], 'updated-processed-image');
    assert.equal(repaints, 1, 'unchanged refreshes do not invalidate anything');
});

test('a cleared grid is rebuilt even when its catalogue signature is unchanged', () => {
    const f = setup(2);
    f.ctx.renderAll();f.grid.innerHTML = '';f.ctx.renderAll();
    assert.equal(f.grid.children.length, 3);
    assert.equal(f.builds(), 4);
});
