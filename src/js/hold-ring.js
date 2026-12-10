/*
 * Hold indicator: a small ring in the bottom-right corner that fills while a key is held toward
 * a hold action. Each hold timer calls HoldRing.start(ms) when it begins; the ring cancels itself
 * on release, on another key, or when the window loses focus, so callers need no cancel paths.
 */
(function () {
    'use strict';

    var END_LINGER_MS = 150;

    var root = null;
    var fill = null;
    var active = false;
    var key = 0;
    var lastDown = 0;
    var hideTimer = null;

    function stop() {
        clearTimeout(hideTimer);
        hideTimer = null;
        active = false;
        if (root) root.classList.remove('run');
    }

    function start(ms) {
        if (!root) {
            root = document.getElementById('hold-ring');
            fill = root && root.querySelector('.hold-ring-fill');
        }
        if (!root || !fill) return;
        stop();
        active = true;
        key = lastDown;
        fill.style.animationDuration = ms + 'ms';
        // Reflow so the fill animation restarts from empty on every hold.
        void root.offsetWidth;
        root.classList.add('run');
        hideTimer = setTimeout(stop, ms + END_LINGER_MS);
    }

    window.addEventListener('keydown', function (e) {
        if (active && e.keyCode !== key) stop();
        if (!e.repeat) lastDown = e.keyCode;
    }, true);
    window.addEventListener('keyup', function (e) {
        if (active && e.keyCode === key) stop();
    }, true);
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); });

    window.HoldRing = { start: start, stop: stop };
})();
