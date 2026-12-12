'use strict';

/* Normalize held directional-key repeats to one fixed navigation cadence. */
(function () {
    var REPEAT_INTERVAL_MS = 200;
    var DIRECTION_KEYS = { 37: true, 38: true, 39: true, 40: true };

    function create(onRepeat, getView, isHidden) {
        var key = 0;
        var view = null;
        var timer = null;

        function stop() {
            if (timer !== null) clearTimeout(timer);
            timer = null;
            key = 0;
            view = null;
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
            timer = setTimeout(repeat, REPEAT_INTERVAL_MS);
        }

        return {
            start: function (nextKey, currentView) {
                stop();
                if (!DIRECTION_KEYS[nextKey]) return false;
                key = nextKey;
                view = currentView;
                timer = setTimeout(repeat, REPEAT_INTERVAL_MS);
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
        REPEAT_INTERVAL_MS: REPEAT_INTERVAL_MS,
        create: create
    };
})();
