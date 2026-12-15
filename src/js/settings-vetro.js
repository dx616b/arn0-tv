/* Central Vetro integration settings shared by Vetro-backed features. */
(function () {
    'use strict';

    var $ = UI.$;
    var el = UI.el;
    var chip = SettingsCore.chip;
    var note = SettingsCore.note;
    var status = 'Not checked yet.';
    var connected = null;
    var statusAt = 0;
    var statusRevision = 0;
    var statusPending = false;
    var statusCallbacks = [];
    var busy = false;

    function vetroPrefs() {
        return Prefs.get().vetro || {};
    }

    function enabled() {
        return vetroPrefs().enabled === true;
    }

    function vetroPort() {
        var value = Number(vetroPrefs().port);
        return isFinite(value) && Math.floor(value) === value && value >= 1024 && value <= 65535 ? value : 0;
    }

    function summary() {
        if (!enabled()) return 'Off';
        if (connected === true) return 'On · Connected';
        if (connected === false && /Shard is not installed/i.test(status)) return 'On · Shard missing';
        if (connected === false && /Shard is installed but switched off/i.test(status)) return 'On · Shard off';
        if (connected === false) return 'On · Not connected';
        return 'On · Check connection';
    }

    function statusText(reason) {
        var messages = {
            'vetro-disabled': 'Vetro integration is turned off.',
            'vetro-not-found': 'Vetro was not found on the configured port.',
            'no-shard': 'Vetro is running, but the Arn0+ Shard is not installed.',
            'shard-off': 'The Arn0+ Shard is installed but switched off in Vetro.',
            'agent-unavailable': 'Vetro is running, but its root agent is unavailable.',
            'vetro-no-answer': 'Vetro did not answer in time; its root agent may be busy.',
            'companion-unreachable': 'The Arn0+ companion service is not running.',
            'companion-timeout': 'The Arn0+ companion did not answer the Vetro check.'
        };
        return messages[reason] || ('Vetro check failed: ' + String(reason || 'unavailable'));
    }

    function finishStatus(result, revision) {
        if (revision !== statusRevision) return;
        statusPending = false;
        statusAt = Date.now();
        connected = !!(result && result.ok && result.value && result.value.ok === true);
        status = connected
            ? 'Connected · Arn0+ Shard ' + (result.value.state || 'ready')
            : statusText(result && result.reason);
        var line = $('vetro-status');
        if (line) line.textContent = status;
        var callbacks = statusCallbacks.slice();
        statusCallbacks = [];
        callbacks.forEach(function (callback) { callback(connected); });
    }

    function checkConnection(callback, force) {
        if (!enabled()) {
            connected = false;
            statusAt = Date.now();
            status = statusText('vetro-disabled');
            var offLine = $('vetro-status');
            if (offLine) offLine.textContent = status;
            if (callback) callback(false);
            return;
        }
        if (!force && statusAt && Date.now() - statusAt < 15000) {
            if (callback) callback(connected === true);
            return;
        }
        if (callback) statusCallbacks.push(callback);
        if (statusPending) return;
        statusPending = true;
        var revision = statusRevision;
        status = 'Checking Vetro…';
        var line = $('vetro-status');
        if (line) line.textContent = status;
        if (!window.SystemInfo || typeof SystemInfo.vetroStatus !== 'function') {
            finishStatus({ ok: false, reason: 'vetro-status-unavailable' }, revision);
            return;
        }
        SystemInfo.vetroStatus().then(function (result) { finishStatus(result, revision); }, function () {
            finishStatus({ ok: false, reason: 'vetro-status-unavailable' }, revision);
        });
    }

    function redraw() {
        SettingsCore.withFocusRestore($('vetro-body'), render);
    }

    function invalidateStatus() {
        statusRevision++;
        statusPending = false;
        var callbacks = statusCallbacks.slice();
        statusCallbacks = [];
        callbacks.forEach(function (callback) { callback(false); });
    }

    function saveEnabled(value) {
        Prefs.get().vetro.enabled = value === true;
        if (!Prefs.save()) {
            UI.toast('Could not save Vetro setting');
            return;
        }
        invalidateStatus();
        connected = value ? null : false;
        statusAt = 0;
        status = value ? 'Checking Vetro…' : statusText('vetro-disabled');
        redraw();
        if (value) checkConnection(null, true);
        else UI.toast('Vetro integration disabled; Vetro-backed features are paused');
    }

    function savePort(value) {
        Prefs.get().vetro.port = value;
        if (!Prefs.save()) {
            UI.toast('Could not save Vetro port');
            return;
        }
        invalidateStatus();
        connected = null;
        statusAt = 0;
        status = 'Port changed. Checking Vetro…';
        redraw();
        checkConnection(null, true);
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

    function setTestStatus(text, isConnected) {
        invalidateStatus();
        status = text;
        connected = isConnected;
        statusAt = Date.now();
        busy = false;
        UI.busyHide();
        var line = $('vetro-status');
        if (line) line.textContent = text;
        UI.toast(text);
    }

    function testScreenOff() {
        if (!enabled()) {
            UI.toast('Turn on Vetro integration before testing');
            return;
        }
        UI.menu('Test screen off?', [
            {
                label: 'Turn off now',
                run: function () {
                    if (busy || !window.ScreenOff) return;
                    busy = true;
                    UI.busyShow();
                    ScreenOff.request(function (reason) {
                        if (!reason) {
                            setTestStatus('Test passed. Press any remote button to wake the panel.', true);
                        } else {
                            setTestStatus('Test failed: ' + ScreenOff.describe(reason), false);
                        }
                    });
                }
            },
            { label: 'Cancel', kind: 'action' }
        ], { detail: 'This end-to-end test turns off the panel. Press any remote button to wake it.' });
    }

    function render() {
        var body = $('vetro-body');
        body.innerHTML = '';

        var enabledBlock = el('div', 'setting-block');
        enabledBlock.appendChild(el('h2', '', 'Vetro integration'));
        var enabledChips = el('div', 'chips');
        enabledChips.appendChild(chip('On', enabled(), { kind: 'enabled', value: true }));
        enabledChips.appendChild(chip('Off', !enabled(), { kind: 'enabled', value: false }));
        enabledBlock.appendChild(enabledChips);
        enabledBlock.appendChild(note('Master switch. Vetro is contacted only by features you enable separately. Turning this off pauses them.'));
        body.appendChild(enabledBlock);

        var portBlock = el('div', 'setting-block');
        portBlock.appendChild(el('h2', '', 'Vetro port'));
        var portChips = el('div', 'chips');
        portChips.appendChild(chip(vetroPort() ? 'Port ' + vetroPort() : 'Auto', true, { kind: 'port' }));
        portBlock.appendChild(portChips);
        portBlock.appendChild(note('Shared by Vetro-backed features. Auto tries Vetro’s usual ports; set a custom port if needed.'));
        body.appendChild(portBlock);

        var testBlock = el('div', 'setting-block');
        testBlock.appendChild(el('h2', '', 'End-to-end test'));
        var testChips = el('div', 'chips');
        testChips.appendChild(chip('Test screen off', false, { kind: 'test' }));
        testChips.appendChild(chip('Check connection', false, { kind: 'check' }));
        testBlock.appendChild(testChips);
        testBlock.appendChild(note('Screen-off test requires the Arn0+ Shard and turns off the panel; press any remote button to wake it.'));
        var statusNote = note(status);
        statusNote.id = 'vetro-status';
        testBlock.appendChild(statusNote);
        body.appendChild(testBlock);
    }

    function show() {
        render();
        checkConnection();
    }

    function activate(item) {
        if (item.kind === 'enabled') saveEnabled(item.value);
        else if (item.kind === 'port') editPort();
        else if (item.kind === 'test') testScreenOff();
        else if (item.kind === 'check') checkConnection(null, true);
    }

    function screenOffAvailable() {
        return enabled() && connected === true;
    }

    window.SettingsVetro = {
        render: render,
        show: show,
        activate: activate,
        summary: summary,
        connected: function () { return connected === true; },
        screenOffAvailable: screenOffAvailable,
        checkConnection: checkConnection
    };
})();
