/*
 * Settings → System → Vetro: the one place for how Arn0+ reaches Vetro. The port is shared by
 * Resource details (RAM readings) and Turn the screen off (Settings → Screen saver); the two
 * buttons check that Vetro and its "Arn0+ screen off" Shard are found and that the screen turns off.
 */
(function () {
    'use strict';

    var $ = UI.$;
    var el = UI.el;
    var chip = SettingsCore.chip;
    var note = SettingsCore.note;

    var status = 'Not tested yet.';
    var busy = false;

    function vetroPort() {
        var appearance = Prefs.get().appearance || {};
        var value = Number(appearance.vetroPort);
        return isFinite(value) && Math.floor(value) === value && value >= 1024 && value <= 65535 ? value : 0;
    }

    function summary() {
        return vetroPort() ? 'Port ' + vetroPort() : 'Auto';
    }

    function redraw() {
        SettingsCore.withFocusRestore($('vetro-body'), render);
    }

    function savePort(value) {
        Prefs.get().appearance.vetroPort = value;
        if (!Prefs.save()) {
            UI.toast('Could not save Vetro port');
            return;
        }
        UI.toast(value ? 'Vetro port saved' : 'Vetro port set to Auto');
        status = 'Port changed. Test the connection.';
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

    function render() {
        var body = $('vetro-body');
        body.innerHTML = '';

        var portBlock = el('div', 'setting-block');
        portBlock.appendChild(el('h2', '', 'Port'));
        var portChips = el('div', 'chips wrap');
        portChips.appendChild(chip(vetroPort() ? 'Port ' + vetroPort() : 'Auto', true, { kind: 'port' }));
        portBlock.appendChild(portChips);
        portBlock.appendChild(note('Used by Resource details and by Turn the screen off. OK changes it.'));
        body.appendChild(portBlock);

        var testBlock = el('div', 'setting-block');
        testBlock.appendChild(el('h2', '', 'Test'));
        var testChips = el('div', 'chips wrap');
        testChips.appendChild(chip('Test connection', false, { kind: 'check' }));
        testChips.appendChild(chip('Test screen off', false, { kind: 'screenoff' }));
        testBlock.appendChild(testChips);
        testBlock.appendChild(note('Both need the "Arn0+ screen off" Shard installed and switched on in Vetro. Test screen off turns the screen off. To turn it on again, press any button on the remote.'));
        var result = note(status);
        result.id = 'vetro-status';
        testBlock.appendChild(result);
        body.appendChild(testBlock);
    }

    function setStatus(text) {
        status = text;
        busy = false;
        UI.busyHide();
        var line = $('vetro-status');
        if (line) line.textContent = text;
        UI.toast(text);
    }

    function activate(item) {
        if (item.kind === 'port') {
            editPort();
            return;
        }
        if (busy || !window.ScreenOff) return;
        if (item.kind === 'check') {
            busy = true;
            UI.busyShow();
            ScreenOff.check(function (result) {
                if (!result.ok) setStatus('Vetro: ' + ScreenOff.describe(result.reason));
                else setStatus('Vetro found on port ' + result.port + '; root agent ' + (result.agentConnected ? 'connected' : 'not connected') + '; screen-off Shard ' + ScreenOff.shardText(result.shard));
            });
        } else if (item.kind === 'screenoff') {
            // Nothing turns the screen back on except a remote key, so ask first.
            UI.menu('Turn the screen off?', [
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
            ], { detail: 'The screen goes off. To turn it on again, press any button on the remote.' });
        }
    }

    window.SettingsVetro = { render: render, activate: activate, summary: summary, editPort: editPort };
})();
