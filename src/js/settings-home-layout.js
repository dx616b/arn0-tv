/*
 * Settings → Top Home layout: reorder Clock / Weather and toggle visibility. Music stays at the top right.
 */
(function () {
    'use strict';

    var $ = UI.$;
    var el = UI.el;
    var KEY = UI.KEY;
    var HOLD_MS = 600;
    var ITEMS = [
        { key: 'clock', label: 'Clock' },
        { key: 'weather', label: 'Weather' },
        { key: 'music', label: 'Music' },
        { key: 'resources', label: 'Resource usage' }
    ];
    var moveIndex = -1;
    var holdTimer = null;
    var holdFired = false;

    function layout() {
        var p = Prefs.get();
        if (!p.homeHeader) {
            p.homeHeader = {
                clock: { position: 2, visible: true },
                weather: { position: 1, visible: true },
                music: { position: 3, visible: true }
            };
        }
        return p.homeHeader;
    }

    function orderedItems() {
        var p = layout();
        return ITEMS.filter(function (item) { return item.key === 'clock' || item.key === 'weather'; }).sort(function (a, b) {
            return p[a.key].position - p[b.key].position;
        });
    }

    function summary() {
        var p = layout();
        var enabled = ITEMS.filter(function (item) {
            return item.key === 'resources' ? Prefs.get().appearance.showSystem : p[item.key].visible !== false;
        }).length;
        return enabled + ' enabled';
    }

    function vetroPort() {
        var value = Number(Prefs.get().appearance.vetroPort);
        return isFinite(value) && Math.floor(value) === value && value >= 1024 && value <= 65535 ? value : 0;
    }

    function saveVetroPort(value) {
        Prefs.get().appearance.vetroPort = value;
        if (!Prefs.save()) {
            UI.toast('Could not save Vetro port');
            return;
        }
        UI.toast(value ? 'Vetro port saved' : 'Vetro port set to Auto');
        if (window.Home && Home.updateSystemStats) Home.updateSystemStats();
        render();
        UI.refresh();
    }

    function editVetroPort() {
        var current = vetroPort();
        UI.menu('Vetro service port', [
            {
                label: 'Auto',
                current: current === 0,
                run: function () { saveVetroPort(0); }
            },
            {
                label: current ? 'Custom port · ' + current : 'Custom port…',
                current: current !== 0,
                run: function () {
                    SettingsCore.rename(current ? String(current) : '', function (value) {
                        if (!/^\d{1,5}$/.test(value)) {
                            UI.toast('Enter a port from 1024 to 65535');
                            return;
                        }
                        var port = Number(value);
                        if (port < 1024 || port > 65535) {
                            UI.toast('Enter a port from 1024 to 65535');
                            return;
                        }
                        saveVetroPort(port);
                    }, { title: 'Vetro port · 1024–65535', maxLength: 5 });
                }
            }
        ], { detail: 'Auto checks common Vetro ports. Set the custom port shown by Vetro if needed.' });
    }

    function render() {
        var list = $('home-layout-list');
        if (!list) return;
        list.innerHTML = '';
        orderedItems().concat(ITEMS.slice(2)).forEach(function (item, index) {
            if (index === 0 || index === 2) {
                var heading = el('li', 'home-layout-group', index === 0 ? 'Header' : 'Top-right corner');
                list.appendChild(heading);
            }
            var setting = item.key === 'resources'
                ? { visible: !!Prefs.get().appearance.showSystem } : layout()[item.key];
            var row = el('li', 'setting-row setting-row-action');
            row.appendChild(el('span', 'setting-label', item.label));
            var status = setting.visible === false ? 'Off' : 'On';
            var value = index < 2 ? ['Left', 'Right'][index] + ' · ' + status : status;
            row.appendChild(el('span', 'setting-value', value));
            row._item = { kind: 'home-layout-item', key: item.key, index: index };
            if (index === moveIndex) row.classList.add('moving');
            list.appendChild(row);
        });
        var portRow = el('li', 'setting-row setting-row-action');
        portRow.appendChild(el('span', 'setting-label', 'Vetro port'));
        portRow.appendChild(el('span', 'setting-value', vetroPort() ? String(vetroPort()) : 'Auto'));
        portRow._item = { kind: 'home-layout-vetro-port' };
        list.appendChild(portRow);
    }

    function applyLayout(changedKey) {
        Prefs.save();
        if (changedKey === 'weather' && window.Weather && Weather.applySettings) {
            Weather.applySettings();
        }
        if (changedKey === 'music' && window.Music && Music.setEnabled) {
            Music.setEnabled(layout().music.visible !== false);
        }
        Appearance.apply();
        if (window.Home) {
            if (Home.updateClock) Home.updateClock();
            if (Home.updateWeather) Home.updateWeather();
            if (Home.updateSystemStats) Home.updateSystemStats();
        }
        if (window.Music && Music.renderBar) Music.renderBar();
        render();
        UI.refresh();
    }

    function toggleVisible(item) {
        if (item.key === 'resources') {
            var appearance = Prefs.get().appearance;
            appearance.showSystem = !appearance.showSystem;
            applyLayout(item.key);
            return;
        }
        var setting = layout()[item.key];
        if (!setting) return;
        setting.visible = setting.visible === false;
        applyLayout(item.key);
    }

    function move(from, to) {
        var items = orderedItems();
        if (to < 0 || to >= items.length) {
            if (window.Sound) Sound.play('edge');
            return false;
        }
        var item = items.splice(from, 1)[0];
        items.splice(to, 0, item);
        items.forEach(function (entry, index) {
            layout()[entry.key].position = index + 1;
        });
        Prefs.save();
        Appearance.apply();
        if (window.Home && Home.updateHeaderSeparators) Home.updateHeaderSeparators();
        moveIndex = to;
        render();
        var row = UI.children($('home-layout-list')).filter(function (row) { return !!row._item; })[to];
        if (row) UI.focusOn(row);
        if (window.Sound) Sound.play('move');
        return true;
    }

    function register() {
        UI.register('home-layout', {
            el: $('home-layout'),
            wrap: true,
            onShow: function () {
                moveIndex = -1;
                holdTimer = null;
                holdFired = false;
                render();
            },
            rows: function () {
                return UI.children($('home-layout-list')).filter(function (row) { return !!row._item; }).map(function (row) { return [row]; });
            },
            onBack: function () {
                if (moveIndex < 0) return false;
                moveIndex = -1;
                render();
                UI.refresh();
                return true;
            },
            onFocus: function () { UI.refreshHints(); },
            onKey: function (key) {
                if (key === KEY.ENTER) {
                    if (holdTimer || holdFired) return true;
                    var focused = document.querySelector('#home-layout .focused');
                    var item = focused && focused._item;
                    if (!item) return false;
                    if (moveIndex >= 0) {
                        moveIndex = -1;
                        render();
                        UI.refresh();
                        if (window.Sound) Sound.play('ok');
                        return true;
                    }
                    if (item.kind === 'home-layout-vetro-port') {
                        editVetroPort();
                        holdFired = true;
                        return true;
                    }
                    if (item.key === 'music' || item.key === 'resources') {
                        toggleVisible(item);
                        holdFired = true;
                        return true;
                    }
                    holdFired = false;
                    holdTimer = setTimeout(function () {
                        holdTimer = null;
                        holdFired = true;
                        moveIndex = item.index;
                        render();
                        var row = UI.children($('home-layout-list')).filter(function (row) { return !!row._item; })[item.index];
                        if (row) UI.focusOn(row);
                        if (window.Sound) Sound.play('ok');
                    }, HOLD_MS);
                    return true;
                }
                if (key === KEY.UP || key === KEY.DOWN) {
                    if (moveIndex < 0) return false;
                    move(moveIndex, moveIndex + (key === KEY.UP ? -1 : 1));
                    return true;
                }
                if (key === KEY.LEFT) {
                    if (moveIndex >= 0) return true;
                    UI.back();
                    return true;
                }
                return false;
            },
            hints: function () {
                if (moveIndex >= 0) return [['▲▼', 'Move'], ['OK / Back', 'Drop']];
                var focused = document.querySelector('#home-layout .focused');
                var item = focused && focused._item;
                var hints = item && item.kind === 'home-layout-vetro-port'
                    ? [['OK', 'Change']]
                    : [['OK', 'Enable / Disable']];
                if (item && (item.key === 'clock' || item.key === 'weather')) hints.push(['Hold OK', 'Move']);
                hints.push(['◀', 'Back']);
                return hints;
            }
        });

        document.addEventListener('keyup', function (event) {
            if (event.keyCode !== KEY.ENTER || !UI.isVisible('home-layout')) return;
            if (holdTimer) {
                clearTimeout(holdTimer);
                holdTimer = null;
                var focused = document.querySelector('#home-layout .focused');
                var item = focused && focused._item;
                if (item && item.kind === 'home-layout-item') toggleVisible(item);
            }
            holdFired = false;
        });
    }

    window.SettingsHomeLayout = { register: register, render: render, summary: summary };
})();
