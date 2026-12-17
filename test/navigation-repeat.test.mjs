import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const repeatSource = readFileSync(new URL('../src/js/navigation-repeat.js', import.meta.url), 'utf8');
const uiSource = readFileSync(new URL('../src/js/ui.js', import.meta.url), 'utf8');

function setup() {
    const timers = new Map();
    let nextId = 1;
    const window = {};
    vm.runInNewContext(repeatSource, {
        window,
        setTimeout(callback, delay) {
            const id = nextId++;
            timers.set(id, { callback, delay });
            return id;
        },
        clearTimeout(id) { timers.delete(id); }
    });
    return { repeat: window.NavigationRepeat, timers };
}

function runNext(timers) {
    const [id, timer] = timers.entries().next().value || [];
    assert.ok(timer, 'a repeat timer is scheduled');
    timers.delete(id);
    timer.callback();
    return timer.delay;
}

test('held directional input accelerates after the first repeat and stops on keyup', () => {
    const { repeat, timers } = setup();
    const calls = [];
    let view = 'home';
    let hidden = false;
    const controller = repeat.create(key => { calls.push(key); return true; }, () => view, () => hidden);

    assert.equal(controller.start(39, view), true);
    assert.equal(runNext(timers), repeat.INITIAL_DELAY_MS);
    assert.ok(repeat.INITIAL_DELAY_MS >= 400, 'a normal press is not repeated');
    assert.deepEqual(calls, [39]);
    assert.equal(runNext(timers), repeat.REPEAT_INTERVAL_MS);
    assert.deepEqual(calls, [39, 39]);
    assert.equal(runNext(timers), repeat.ACCELERATED_INTERVAL_MS);
    assert.deepEqual(calls, [39, 39, 39]);

    controller.keyup(39);
    assert.equal(timers.size, 0);
});

test('held navigation stops when the view changes or the app is hidden', () => {
    const { repeat, timers } = setup();
    const calls = [];
    let view = 'settings';
    let hidden = false;
    const controller = repeat.create(key => { calls.push(key); return true; }, () => view, () => hidden);

    controller.start(40, view);
    view = 'settings-detail';
    runNext(timers);
    assert.deepEqual(calls, []);
    assert.equal(timers.size, 0);

    view = 'settings';
    controller.start(40, view);
    hidden = true;
    runNext(timers);
    assert.deepEqual(calls, []);
    assert.equal(timers.size, 0);
});

test('the UI ignores platform repeat events and uses the shared directional repeat controller', () => {
    assert.match(uiSource, /e\.repeat \|\| navigationRepeat\.isActive\(k\)/);
    assert.match(uiSource, /navigationRepeat\.start\(k, viewAtDown\)/);
    assert.match(uiSource, /document\.addEventListener\('keyup', onKeyUp\)/);
});
