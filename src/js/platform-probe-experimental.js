/* Development/local builds only: the state-changing power experiment is never shipped
 * in normal release WGTs. The read-only PlatformProbe remains available in every build.
 */
(function () {
    'use strict';

    var log = DevLog.log;
    var RECOVER_MS = 5000;

    function errText(error) {
        return error ? (error.name || 'Error') + ': ' + (error.message || String(error)) : 'no error';
    }

    function tryScreenOff() {
        var power = (window.tizen && window.tizen.power) || (window.webapis && window.webapis.power);
        if (!power) {
            log('Screen off: no power API on this TV (neither tizen.power nor webapis.power)');
            UI.toast('No power API on this TV');
            return;
        }
        if (typeof power.turnScreenOff !== 'function') {
            log('Screen off: power API present but has no turnScreenOff(); members above');
            UI.toast('No turnScreenOff() on this TV');
            return;
        }

        log('Screen off: calling turnScreenOff(), restoring in ' + (RECOVER_MS / 1000) + ' s');
        UI.busyShow();
        // Best-effort recovery only: the platform may suspend timers while the panel is off.
        setTimeout(function () {
            UI.busyHide();
            try {
                if (typeof power.turnScreenOn === 'function') {
                    power.turnScreenOn();
                    log('Screen off: turnScreenOn() returned normally');
                } else log('Screen off: no turnScreenOn() to recover with — press a key on the remote');
            } catch (error) { log('Screen off: turnScreenOn() threw ' + errText(error)); }
        }, RECOVER_MS);
        try {
            power.turnScreenOff();
            log('Screen off: turnScreenOff() returned normally — watch whether the panel actually went off');
        } catch (error) { log('Screen off: turnScreenOff() threw ' + errText(error)); }
    }

    var standardActions = PlatformProbe.actions;
    PlatformProbe.actions = function () {
        return standardActions().concat([
            { label: 'Platform probe: try turning the screen off (recovers after 5 s)', run: tryScreenOff }
        ]);
    };
})();
