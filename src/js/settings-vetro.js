/* Vetro port and screen-off test controls embedded in Settings → Screen saver. */
(function () {
    'use strict';

    var $ = UI.$;
    var chip = SettingsCore.chip;
    var note = SettingsCore.note;

    var status = 'Not tested yet.';
    var busy = false;

    function vetroPort() {
        var appearance = Prefs.get().appearance || {};
        var value = Number(appearance.vetroPort);
        return isFinite(value) && Math.floor(value) === value && value >= 1024 && value <= 65535 ? value : 0;
    }

    function redraw() {
        SettingsCore.withFocusRestore($('screensaver-body'), SettingsScreensaver.render);
    }

    function savePort(value) {
        Prefs.get().appearance.vetroPort = value;
        if (!Prefs.save()) {
            UI.toast('Could not save Vetro port');
            return;
        }
        UI.toast(value ? 'Vetro port saved' : 'Vetro port set to Auto');
        status = 'Port changed. Test screen off.';
        redraw();
    }

    function editPort() {
        var current = vetroPort();
        UI.menu('Vetro port', [
            { label: 'Auto', current: current === 0, run: function () { savePort(0); } },
            {
                label: current ? 'Custom port · ' + current : 'Custom port…',
                current: current !== 0,
                run: function () {
                    SettingsCore.rename(current ? String(current) : '', function (value) {
                        var port = /^\d{1,5}$/.test(value) ? Number(value) : 0;
                        if (port < 1024 || port > 65535) {
                            UI.toast('Enter a port from 1024 to 65535');
                            return;
                        }
                        savePort(port);
                    }, { title: 'Vetro port · 1024–65535', maxLength: 5 });
                }
            }
        ], { detail: 'Auto tries Vetro’s usual ports (9005, 8099, 9000). Set the port Vetro shows if it uses another.' });
    }

    function appendInlineControls(chips) {
        chips.appendChild(chip(vetroPort() ? 'Port ' + vetroPort() : 'Vetro · Auto', true, { kind: 'port' }));
        chips.appendChild(chip('Test', false, { kind: 'screenoff' }));
    }

    function inlineStatusNote() {
        var result = note(status);
        result.id = 'screensaver-vetro-status';
        return result;
    }

    function setStatus(text) {
        status = text;
        busy = false;
        UI.busyHide();
        var line = $('screensaver-vetro-status');
        if (line) line.textContent = text;
        UI.toast(text);
    }

    function activateInline(item) {
        if (item.kind === 'port') {
            editPort();
            return;
        }
        if (item.kind !== 'screenoff' || busy || !window.ScreenOff) return;
        UI.menu('Test screen off?', [
            {
                label: 'Turn off now',
                run: function () {
                    busy = true;
                    UI.busyShow();
                    ScreenOff.request(function (reason) {
                        setStatus(reason ? 'Screen off: ' + ScreenOff.describe(reason) : 'Screen is off. Press any button on the remote to turn it on.');
                    });
                }
            },
            { label: 'Cancel', kind: 'action' }
        ], { detail: 'The screen goes off. Press any button on the remote to turn it on again.' });
    }

    window.SettingsVetro = {
        appendInlineControls: appendInlineControls,
        inlineStatusNote: inlineStatusNote,
        activateInline: activateInline
    };
})();
