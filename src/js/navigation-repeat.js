'use strict';

/* Normalize held directional-key repeats to one fixed navigation cadence. */
(function () {
    // The TV's native repeat waits about half a second before firing; starting our own repeat
    // that early turned ordinary presses on slower remotes into two moves (#117).
    var INITIAL_DELAY_MS = 450;
    var REPEAT_INTERVAL_MS = 200;
    var ACCELERATED_INTERVAL_MS = 120;
    var DIRECTION_KEYS = { 37: true, 38: true, 39: true, 40: true };

    function create(onRepeat, getView, isHidden) {
        var key = 0;
        var view = null;
        var timer = null;
        var repeatCount = 0;

        function stop() {
            if (timer !== null) clearTimeout(timer);
            timer = null;
            key = 0;
            view = null;
            repeatCount = 0;
        }

        function repeat() {
            timer = null;
            if (!key || (isHidden && isHidden()) || getView() !== view) {
                stop();
                return;
            }
            var activeKey = key;
            var activeView = view;
            if (onRepeat(activeKey) === false || key !== activeKey || getView() !== activeView ||
                    (isHidden && isHidden())) {
                stop();
                return;
            }
            repeatCount++;
            timer = setTimeout(repeat, repeatCount === 1
                ? REPEAT_INTERVAL_MS : ACCELERATED_INTERVAL_MS);
        }

        return {
            start: function (nextKey, currentView) {
                stop();
                if (!DIRECTION_KEYS[nextKey]) return false;
                key = nextKey;
                view = currentView;
                timer = setTimeout(repeat, INITIAL_DELAY_MS);
                return true;
            },
            isActive: function (testKey) { return key === testKey; },
            keyup: function (releasedKey) {
                if (releasedKey === key) stop();
            },
            stop: stop
        };
    }

    window.NavigationRepeat = {
        INITIAL_DELAY_MS: INITIAL_DELAY_MS,
        REPEAT_INTERVAL_MS: REPEAT_INTERVAL_MS,
        ACCELERATED_INTERVAL_MS: ACCELERATED_INTERVAL_MS,
        create: create
    };
})();
