/* On-demand Vetro resource monitor for Settings → System. */
(function () {
    'use strict';

    var $ = UI.$;
    var el = UI.el;
    var KEY = UI.KEY;
    var POLL_MS = 5000;
    var live = false;
    var liveTimer = null;
    var networkRetryTimer = null;
    var networkRetryUsed = false;
    var requestPending = false;
    var queuedRequest = false;
    var queuedForce = false;
    var revision = 0;
    var pageActive = false;
    var portRow = $('system-info-port');
    var portValue = $('system-info-port-value');
    var refreshRow = $('system-info-refresh');
    var refreshLabel = refreshRow.querySelector('.setting-label');
    var updated = $('system-info-updated');
    var note = $('system-info-note');
    var summary = $('system-info-summary');
    var gauges = $('system-info-gauges');
    var panels = $('system-info-panels');

    function setText(node, value) {
        node.textContent = value == null ? '' : String(value);
    }

    function metricCard(container, label) {
        var card = el('div', 'resource-metric');
        var labelEl = el('div', 'resource-metric-label', label);
        var valueEl = el('div', 'resource-metric-value', 'N/A');
        var detailEl = el('div', 'resource-metric-detail');
        card.appendChild(labelEl);
        card.appendChild(valueEl);
        card.appendChild(detailEl);
        container.appendChild(card);
        return { card: card, label: labelEl, value: valueEl, detail: detailEl };
    }

    function updateMetric(metric, label, value, detail) {
        setText(metric.label, label);
        setText(metric.value, value);
        setText(metric.detail, detail);
    }

    function gaugeCard(label) {
        var card = el('div', 'resource-gauge');
        var head = el('div', 'resource-gauge-head');
        var labelEl = el('span', 'resource-gauge-label', label);
        var valueEl = el('span', 'resource-gauge-value', 'N/A');
        head.appendChild(labelEl);
        head.appendChild(valueEl);
        var track = el('div', 'resource-gauge-track');
        var fill = el('span', 'resource-gauge-fill');
        fill.style.width = '0%';
        track.appendChild(fill);
        card.appendChild(head);
        card.appendChild(track);
        return { card: card, value: valueEl, fill: fill };
    }

    function panel(title, className) {
        var block = el('div', 'resource-panel' + (className ? ' ' + className : ''));
        block.appendChild(el('h2', 'resource-panel-title', title));
        return block;
    }

    function panelMetric(parent, label) {
        var row = el('div', 'resource-panel-metric');
        var labelEl = el('span', 'resource-panel-label', label);
        var valueEl = el('span', 'resource-panel-value', 'N/A');
        row.appendChild(labelEl);
        row.appendChild(valueEl);
        parent.appendChild(row);
        return valueEl;
    }

    function rate(bytes) {
        if (typeof bytes !== 'number' || !isFinite(bytes) || bytes < 0) return 'N/A';
        if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MiB/s';
        if (bytes >= 1024) return Math.round(bytes / 1024) + ' KiB/s';
        return Math.round(bytes) + ' B/s';
    }

    function uptime(seconds) {
        if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return 'N/A';
        var hours = seconds / 3600;
        return hours >= 24 ? Math.floor(hours / 24) + ' d · ' + Math.floor(hours % 24) + ' h'
            : hours.toFixed(1) + ' h';
    }

    function percent(value) {
        return typeof value === 'number' && isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
    }

    function vetroPort() {
        var appearance = Prefs.get().appearance || {};
        var value = Number(appearance.vetroPort);
        return isFinite(value) && Math.floor(value) === value && value >= 1024 && value <= 65535 ? value : 0;
    }

    function renderPort() {
        setText(portValue, vetroPort() || 'Auto');
    }

    function saveVetroPort(value) {
        Prefs.get().appearance.vetroPort = value;
        if (!Prefs.save()) {
            UI.toast('Could not save Vetro port');
            return;
        }
        UI.toast(value ? 'Vetro port saved' : 'Vetro port set to Auto');
        renderPort();
        revision++;
        queuedRequest = false;
        queuedForce = false;
        UI.focusOn(refreshRow);
        refresh(true);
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

    var metrics = {
        cpu: metricCard(summary, 'CPU'),
        ram: metricCard(summary, 'Available RAM'),
        storage: metricCard(summary, 'Free storage'),
        network: metricCard(summary, 'Network · down / up')
    };
    var gaugesData = {
        cpu: gaugeCard('CPU usage'),
        ram: gaugeCard('Available RAM')
    };
    gauges.appendChild(gaugesData.cpu.card);
    gauges.appendChild(gaugesData.ram.card);
    var cpuPanel = panel('CPU by core');
    var cpuRows = [];
    for (var i = 0; i < 8; i++) {
        var row = el('div', 'resource-core hidden');
        var name = el('span', 'resource-core-name');
        var track = el('span', 'resource-core-track');
        var fill = el('span', 'resource-core-fill');
        var value = el('span', 'resource-core-value');
        track.appendChild(fill);
        row.appendChild(name);
        row.appendChild(track);
        row.appendChild(value);
        cpuPanel.appendChild(row);
        cpuRows.push({ row: row, name: name, fill: fill, value: value });
    }
    var cpuEmpty = el('p', 'resource-panel-empty', 'Per-core readings need Vetro.');
    cpuPanel.appendChild(cpuEmpty);
    var cpuFoot = el('div', 'resource-panel-foot');
    var cpuLoad = el('span', '');
    var cpuThermal = el('span', '');
    cpuFoot.appendChild(cpuLoad);
    cpuFoot.appendChild(cpuThermal);
    cpuPanel.appendChild(cpuFoot);

    var memoryPanel = panel('Compressed memory · ZRAM');
    var zramLogical = panelMetric(memoryPanel, 'Logical data');
    var zramPhysical = panelMetric(memoryPanel, 'RAM used');
    var zramRatio = panelMetric(memoryPanel, 'ZRAM logical / swap total');
    var swapAvailable = panelMetric(memoryPanel, 'Available swap');
    var memoryNote = el('p', 'resource-panel-note', 'Logical size can exceed the physical RAM it occupies.');
    memoryPanel.appendChild(memoryNote);
    panels.appendChild(cpuPanel);
    panels.appendChild(memoryPanel);

    function sourceNote(snap) {
        if (snap.vetroResources) return 'Source: Vetro. TV readings fill any unavailable fields.';
        var reason = String(snap.vetroError || 'unavailable').replace(/[^a-z0-9-]/gi, '').slice(0, 64);
        var message = 'Vetro unavailable';
        if (/^service-/.test(reason)) message = 'Resource bridge could not start';
        else if (reason === 'local-service-unreachable') message = 'Resource bridge is not reachable on port 8123';
        else if (reason === 'local-service-timeout') message = 'Resource bridge request timed out';
        else if (reason === 'discovery-timeout') message = 'Vetro port discovery timed out';
        return 'Source: TV fallback. ' + message + ' (' + reason + ').';
    }

    function render(snap) {
        var vetro = snap.vetroResources || {};
        var tizenCpu = snap.cpu && snap.cpu.ok && snap.cpu.value && typeof snap.cpu.value.load === 'number'
            ? snap.cpu.value.load * 100 : null;
        var cpuPercent = percent(vetro.cpuPercent != null ? vetro.cpuPercent : tizenCpu);
        var memoryStatus = snap.memory && snap.memory.ok && snap.memory.value && snap.memory.value.status;
        var memory = snap.vetroMemory;
        var available = memory ? memory.availableBytes : null;
        var total = memory ? memory.totalBytes : null;
        var network = vetro.network || [];
        var rxValues = network.filter(function (entry) { return typeof entry.rxPerSecond === 'number'; });
        var txValues = network.filter(function (entry) { return typeof entry.txPerSecond === 'number'; });
        var rx = rxValues.reduce(function (sum, entry) { return sum + entry.rxPerSecond; }, 0);
        var tx = txValues.reduce(function (sum, entry) { return sum + entry.txPerSecond; }, 0);
        var storage = vetro.storage;
        if (!storage) {
            var units = snap.storage && snap.storage.ok && snap.storage.value && snap.storage.value.units || [];
            var unit = units[0];
            if (unit && typeof unit.capacity === 'number' && typeof unit.availableCapacity === 'number' && unit.capacity > 0) {
                storage = {
                    totalBytes: unit.capacity,
                    availableBytes: unit.availableCapacity,
                    usedPercent: Math.round((unit.capacity - unit.availableCapacity) * 100 / unit.capacity),
                    mount: 'TV storage'
                };
            }
        }

        updateMetric(metrics.cpu, 'CPU', cpuPercent == null ? 'N/A' : Math.round(cpuPercent) + '%',
            [vetro.coreCount ? vetro.coreCount + ' cores' : '', typeof vetro.frequencyMHz === 'number'
                ? Math.round(vetro.frequencyMHz).toLocaleString() + ' MHz' : ''].filter(Boolean).join(' · ') || 'TV reading');
        updateMetric(metrics.ram, memory ? 'Available RAM' : 'Memory status',
            memory ? SystemInfo.bytes(available) : (memoryStatus || 'N/A'),
            memory ? 'Total ' + SystemInfo.bytes(total) : 'TV status fallback');
        updateMetric(metrics.storage, 'Free storage', storage ? SystemInfo.bytes(storage.availableBytes) : 'N/A',
            storage ? Math.round(storage.usedPercent || 0) + '% used · ' + (storage.mount || 'storage') : 'Unavailable');
        updateMetric(metrics.network, 'Network · down / up',
            (rxValues.length ? rate(rx) : 'N/A') + ' / ' + (txValues.length ? rate(tx) : 'N/A'),
            network.map(function (entry) { return entry.name; }).join(' · ') || 'Interfaces unavailable');

        var cpuValue = cpuPercent == null ? null : Math.round(cpuPercent);
        setText(gaugesData.cpu.value, cpuValue == null ? 'N/A' : cpuValue + '%');
        gaugesData.cpu.fill.style.width = (cpuValue == null ? 0 : cpuValue) + '%';
        var availablePercent = total > 0 && available != null ? Math.round(available * 100 / total) : null;
        setText(gaugesData.ram.value, availablePercent == null ? 'N/A' : availablePercent + '% available');
        gaugesData.ram.fill.style.width = (availablePercent == null ? 0 : availablePercent) + '%';

        var cores = vetro.cores || [];
        cpuEmpty.classList.toggle('hidden', cores.length > 0);
        cpuRows.forEach(function (item, index) {
            var core = cores[index];
            item.row.classList.toggle('hidden', !core);
            if (!core) return;
            setText(item.name, String(core.name || 'CPU' + index).toUpperCase());
            var corePercent = percent(core.percent);
            item.fill.style.width = (corePercent == null ? 0 : corePercent) + '%';
            setText(item.value, corePercent == null ? 'N/A' : Math.round(corePercent) + '%');
        });
        setText(cpuLoad, 'Load 1 / 5 / 15 min: ' + (vetro.loadAverage
            ? vetro.loadAverage.map(function (value) { return value.toFixed(2); }).join(' / ') : 'N/A'));
        setText(cpuThermal, 'Temperature: ' + (typeof vetro.temperatureC === 'number'
            ? Math.round(vetro.temperatureC) + ' °C' : 'N/A') + ' · Uptime ' + uptime(vetro.uptimeSeconds));

        var swap = vetro.swap;
        var zram = vetro.zram;
        setText(zramLogical, zram ? SystemInfo.bytes(zram.logicalBytes) : 'N/A');
        setText(zramPhysical, zram ? SystemInfo.bytes(zram.physicalBytes) : 'N/A');
        setText(zramRatio, zram && zram.swapTotalBytes
            ? SystemInfo.gbPair(zram.logicalBytes, zram.swapTotalBytes) : 'N/A');
        setText(swapAvailable, swap && swap.totalBytes > 0
            ? SystemInfo.bytes(swap.freeBytes) + ' / ' + SystemInfo.bytes(swap.totalBytes)
            : (swap ? 'Off' : 'N/A'));

        setText(note, sourceNote(snap));
        setText(updated, (live ? 'Live updates on' : 'Live updates off') + ' · Last sample · ' + new Date().toLocaleTimeString());
    }

    function hasNetworkRates(snap) {
        var network = snap && snap.vetroResources && snap.vetroResources.network || [];
        return network.some(function (entry) {
            return typeof entry.rxPerSecond === 'number' || typeof entry.txPerSecond === 'number';
        });
    }

    function refresh(force) {
        if (!pageActive || !UI.isVisible('system-info')) return;
        if (requestPending) {
            queuedRequest = true;
            queuedForce = queuedForce || force === true;
            return;
        }
        requestPending = true;
        setText(note, 'Connecting to the Vetro resource bridge…');
        var requestRevision = revision;
        SystemInfo.snapshot({ includeVetro: true, forceVetro: force === true }).then(function (snap) {
            if (requestRevision !== revision || !pageActive || !UI.isVisible('system-info')) return;
            render(snap);
            if (live && snap.vetroResources && !networkRetryUsed && !hasNetworkRates(snap)) {
                networkRetryUsed = true;
                networkRetryTimer = setTimeout(function () {
                    networkRetryTimer = null;
                    if (live && pageActive && UI.isVisible('system-info')) refresh(true);
                }, 2300);
            }
        }).catch(function () {
            if (requestRevision !== revision || !pageActive || !UI.isVisible('system-info')) return;
            setText(note, 'Resource details are unavailable.');
        }).then(function () {
            requestPending = false;
            if (queuedRequest && pageActive && UI.isVisible('system-info')) {
                var shouldForce = queuedForce;
                queuedRequest = false;
                queuedForce = false;
                refresh(shouldForce);
            }
        });
    }

    function stopLive() {
        if (liveTimer) clearInterval(liveTimer);
        if (networkRetryTimer) clearTimeout(networkRetryTimer);
        liveTimer = null;
        networkRetryTimer = null;
        networkRetryUsed = false;
        live = false;
        revision++;
        queuedRequest = false;
        queuedForce = false;
        setText(refreshLabel, 'Start live');
        if (updated.textContent) setText(updated, 'Live updates off · ' + updated.textContent.replace(/^Live updates on · /, ''));
    }

    function startLive() {
        if (live) { stopLive(); return; }
        live = true;
        networkRetryUsed = false;
        setText(refreshLabel, 'Stop live');
        refresh(true);
        liveTimer = setInterval(function () {
            if (document.hidden || !UI.isVisible('system-info')) {
                pageActive = false;
                stopLive();
                return;
            }
            refresh(true);
        }, POLL_MS);
    }

    portRow._item = { kind: 'resource-port' };
    refreshRow._item = { kind: 'resource-refresh' };
    UI.register('system-info', {
        el: $('system-info'),
        wrap: false,
        rows: function () { return [[refreshRow, portRow]]; },
        onFocus: function () { UI.refreshHints(); },
        onShow: function () {
            stopLive();
            pageActive = true;
            $('system-info-body').scrollTop = 0;
            renderPort();
            setText(updated, 'Live updates off');
            setText(note, 'Press Start live to sample detailed resources.');
        },
        onBack: function () { stopLive(); pageActive = false; return false; },
        activate: function (item) {
            if (item.kind === 'resource-port') editVetroPort();
            else startLive();
        },
        onKey: function (key) {
            if (key === KEY.LEFT && UI.atRowStart()) {
                UI.back();
                return true;
            }
            return false;
        },
        hints: function () {
            var focused = document.querySelector('#system-info .focused');
            var isPort = focused && focused._item && focused._item.kind === 'resource-port';
            return [['OK', isPort ? 'Set port' : 'Start / Stop'], ['◀', isPort ? 'Start / Stop' : 'Back']];
        }
    });
    document.addEventListener('visibilitychange', function () {
        if (document.hidden && live) stopLive();
    });
})();
