import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../src/js/platform-probe.js', import.meta.url), 'utf8');
const experimental = readFileSync(new URL('../src/js/platform-probe-experimental.js', import.meta.url), 'utf8');
const render = readFileSync(new URL('../src/js/render-probe.js', import.meta.url), 'utf8');
function setup(tizen) {
    const logs = [];
    const toasts = [];
    let busy = 0;
    const ctx = vm.createContext({ tizen, DevLog: { log: message => logs.push(message) },
        UI: { busyShow: () => busy++, busyHide: () => busy--, toast: text => toasts.push(text) },
        setTimeout() { assert.fail('read-only probes must not schedule power changes'); },
        requestAnimationFrame() { assert.fail('loading diagnostic modules must not start benchmarks'); } });
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    return { ctx, logs, toasts, busy: () => busy };
}

test('standard platform probe registers only a read-only action and never runs at startup', () => {
    const f = setup();
    const actions = f.ctx.PlatformProbe.actions();
    assert.equal(actions.length, 1);
    assert.equal(actions[0].label, 'Platform probe: what APIs this TV exposes');
    assert.equal(f.logs.length, 0);
    assert.equal(f.busy(), 0);
    assert.doesNotMatch(source, /function tryScreenOff|power\.turnScreenOff\(/);
});

test('API inventory reports capabilities without invoking power-changing methods', () => {
    const f = setup({ power: { isScreenOn: () => true,
        turnScreenOff() { assert.fail('read-only action changed power'); },
        turnScreenOn() { assert.fail('read-only action changed power'); } },
        productinfo: { getRealModel: () => 'Test model' } });
    f.ctx.PlatformProbe.actions()[0].run();
    assert.ok(f.logs.some(line => line.includes('isScreenOn() -> true')));
    assert.ok(f.logs.some(line => line.includes('Test model')));
    assert.equal(f.busy(), 0);
    assert.match(f.toasts[0], /done/);
});

test('a throwing native API getter cannot leave the busy indicator stuck', () => {
    const native = {};
    Object.defineProperty(native, 'power', { get() { throw new Error('Permission denied'); } });
    const f = setup(native);
    assert.doesNotThrow(() => f.ctx.PlatformProbe.actions()[0].run());
    assert.equal(f.busy(), 0);
    assert.match(f.toasts[0], /incomplete/);
});

test('local experimental module adds its action separately; render module stays idle until selected', () => {
    const f = setup();
    vm.runInContext(experimental, f.ctx);
    assert.equal(f.ctx.PlatformProbe.actions().length, 2);
    assert.match(f.ctx.PlatformProbe.actions()[1].label, /screen off/);
    vm.runInContext(render, f.ctx);
    assert.ok(f.ctx.RenderProbe.actions().some(action => action.label.includes('environment and CSS support')));
    assert.equal(f.logs.length, 0);
    assert.equal(f.busy(), 0);
});
