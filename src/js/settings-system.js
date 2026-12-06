/* On-demand Vetro resource monitor for Settings → System. */
(function () {
    'use strict';

    var $ = UI.$;
    var el = UI.el;
    var KEY = UI.KEY;
    var revision = 0;
    var summary = $('system-info-summary');
    var gauges = $('system-info-gauges');
    var panels = $('system-info-panels');
    var note = $('system-info-note');
    var updated = $('system-info-updated');
    var refreshRow = $('system-info-refresh');

    function setText(parent, tag, className, text) {
        var node = el(tag, className || '', text == null ? '' : String(text));
        parent.appendChild(node);
        return node;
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

    function metricCard(label, value, detail) {
        var card = el('div', 'resource-metric');
        setText(card, 'div', 'resource-metric-label', label);
        setText(card, 'div', 'resource-metric-value', value);
        if (detail) setText(card, 'div', 'resource-metric-detail', detail);
        return card;
    }

    function gaugeCard(label, value, fill) {
        var card = el('div', 'resource-gauge');
        var head = el('div', 'resource-gauge-head');
        head.appendChild(el('span', 'resource-gauge-label', label));
        head.appendChild(el('span', 'resource-gauge-value', value));
        card.appendChild(head);
        var track = el('div', 'resource-gauge-track');
        var bar = el('span', 'resource-gauge-fill');
        bar.style.width = (fill == null ? 0 : percent(fill)) + '%';
        track.appendChild(bar);
        card.appendChild(track);
        return card;
    }

    function panel(title, className) {
        var block = el('div', 'resource-panel' + (className ? ' ' + className : ''));
        setText(block, 'h2', 'resource-panel-title', title);
        return block;
    }

    function addPanelMetric(parent, label, value) {
        var row = el('div', 'resource-panel-metric');
        row.appendChild(el('span', 'resource-panel-label', label));
        row.appendChild(el('span', 'resource-panel-value', value));
        parent.appendChild(row);
    }

    function networkTotals(network) {
        var rx = network.filter(function (entry) { return typeof entry.rxPerSecond === 'number'; });
        var tx = network.filter(function (entry) { return typeof entry.txPerSecond === 'number'; });
        return {
            down: rx.length ? rx.reduce(function (sum, entry) { return sum + entry.rxPerSecond; }, 0) : null,
            up: tx.length ? tx.reduce(function (sum, entry) { return sum + entry.txPerSecond; }, 0) : null,
            names: network.map(function (entry) { return entry.name; }).join(' · ')
        };
    }

    function render(snap) {
        summary.innerHTML = '';
        gauges.innerHTML = '';
        panels.innerHTML = '';

        var vetro = snap.vetroResources || {};
        var cpuTizen = snap.cpu && snap.cpu.ok && snap.cpu.value && typeof snap.cpu.value.load === 'number'
            ? snap.cpu.value.load * 100 : null;
        var cpuPercent = percent(vetro.cpuPercent != null ? vetro.cpuPercent : cpuTizen);
        var memoryStatus = snap.memory && snap.memory.ok && snap.memory.value && snap.memory.value.status;
        var memory = snap.vetroMemory;
        var available = memory ? memory.availableBytes : null;
        var total = memory ? memory.totalBytes : null;
        var network = networkTotals(vetro.network || []);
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

        summary.appendChild(metricCard('CPU', cpuPercent == null ? 'N/A' : Math.round(cpuPercent) + '%',
            [vetro.coreCount ? vetro.coreCount + ' cores' : '', typeof vetro.frequencyMHz === 'number'
                ? Math.round(vetro.frequencyMHz).toLocaleString() + ' MHz' : ''].filter(Boolean).join(' · ') || 'TV reading'));
        summary.appendChild(metricCard('Available RAM', memory ? SystemInfo.bytes(available) : 'N/A',
            memory ? 'Total ' + SystemInfo.bytes(total) : (memoryStatus ? 'TV status: ' + memoryStatus : 'Unavailable')));
        summary.appendChild(metricCard('Free storage', storage ? SystemInfo.bytes(storage.availableBytes) : 'N/A',
            storage ? Math.round(storage.usedPercent || 0) + '% used · ' + (storage.mount || 'storage') : 'Unavailable'));
        summary.appendChild(metricCard('Network · down / up',
            (network.down == null ? 'N/A' : rate(network.down)) + ' / ' + (network.up == null ? 'N/A' : rate(network.up)),
            network.names || 'Interfaces unavailable'));

        gauges.appendChild(gaugeCard('CPU usage', cpuPercent == null ? 'N/A' : Math.round(cpuPercent) + '%', cpuPercent));
        var availablePercent = total > 0 && available != null ? available * 100 / total : null;
        gauges.appendChild(gaugeCard('Available RAM', availablePercent == null ? 'N/A' : Math.round(availablePercent) + '% available', availablePercent));

        var cpuPanel = panel('CPU by core');
        if (vetro.cores && vetro.cores.length) {
            vetro.cores.forEach(function (core) {
                var row = el('div', 'resource-core');
                row.appendChild(el('span', 'resource-core-name', String(core.name || '').toUpperCase()));
                var track = el('span', 'resource-core-track');
                var bar = el('span', 'resource-core-fill');
                bar.style.width = (percent(core.percent) == null ? 0 : percent(core.percent)) + '%';
                track.appendChild(bar);
                row.appendChild(track);
                row.appendChild(el('span', 'resource-core-value', typeof core.percent === 'number' ? Math.round(core.percent) + '%' : 'N/A'));
                cpuPanel.appendChild(row);
            });
        } else {
            setText(cpuPanel, 'p', 'resource-panel-empty', 'Per-core readings need Vetro.');
        }
        var cpuFoot = el('div', 'resource-panel-foot');
        cpuFoot.appendChild(el('span', '', 'Load 1 / 5 / 15 min: ' + (vetro.loadAverage
            ? vetro.loadAverage.map(function (value) { return value.toFixed(2); }).join(' / ') : 'N/A')));
        cpuFoot.appendChild(el('span', '', 'Temperature: ' + (typeof vetro.temperatureC === 'number'
            ? Math.round(vetro.temperatureC) + ' °C' : 'N/A') + ' · Uptime ' + uptime(vetro.uptimeSeconds)));
        cpuPanel.appendChild(cpuFoot);
        panels.appendChild(cpuPanel);

        var memoryPanel = panel('Compressed memory · ZRAM');
        var zram = vetro.zram;
        var swap = vetro.swap;
        addPanelMetric(memoryPanel, 'Logical data', zram ? SystemInfo.bytes(zram.logicalBytes) : 'N/A');
        addPanelMetric(memoryPanel, 'RAM used', zram ? SystemInfo.bytes(zram.physicalBytes) : 'N/A');
        addPanelMetric(memoryPanel, 'ZRAM logical / swap total', zram && zram.swapTotalBytes
            ? SystemInfo.gbPair(zram.logicalBytes, zram.swapTotalBytes) : 'N/A');
        addPanelMetric(memoryPanel, 'Available swap', swap && swap.totalBytes > 0
            ? SystemInfo.bytes(swap.freeBytes) + ' / ' + SystemInfo.bytes(swap.totalBytes)
            : (swap ? 'Off' : 'N/A'));
        setText(memoryPanel, 'p', 'resource-panel-note', 'Logical size can exceed the physical RAM it occupies.');
        panels.appendChild(memoryPanel);

        note.textContent = 'Vetro supplies detailed metrics when reachable. The TV memory status is the RAM fallback.';
        updated.textContent = 'Last sample · ' + new Date().toLocaleTimeString();
    }

    function hasNetworkRates(snap) {
        var network = snap && snap.vetroResources && snap.vetroResources.network || [];
        return network.some(function (entry) {
            return typeof entry.rxPerSecond === 'number' || typeof entry.txPerSecond === 'number';
        });
    }

    function refresh() {
        var current = ++revision;
        summary.innerHTML = '';
        gauges.innerHTML = '';
        panels.innerHTML = '';
        note.textContent = 'Reading resource details…';
        updated.textContent = '';
        SystemInfo.snapshot({ forceVetro: true }).then(function (snap) {
            if (current !== revision || !UI.isVisible('system-info')) return;
            render(snap);
            if (snap.vetroResources && !hasNetworkRates(snap)) {
                note.textContent = 'Sampling network rates…';
                setTimeout(function () {
                    if (current !== revision || !UI.isVisible('system-info')) return;
                    SystemInfo.snapshot({ forceVetro: true }).then(function (next) {
                        if (current !== revision || !UI.isVisible('system-info')) return;
                        render(next);
                        UI.refresh();
                    });
                }, 2300);
            }
            UI.refresh();
        }).catch(function () {
            if (current !== revision || !UI.isVisible('system-info')) return;
            summary.innerHTML = '';
            gauges.innerHTML = '';
            panels.innerHTML = '';
            note.textContent = 'Resource details are unavailable.';
            UI.refresh();
        });
    }

    refreshRow._item = { kind: 'resource-refresh' };
    UI.register('system-info', {
        el: $('system-info'),
        wrap: false,
        rows: function () { return [[refreshRow]]; },
        focusEl: function () { return refreshRow; },
        onShow: function () {
            $('system-info-body').scrollTop = 0;
            refresh();
        },
        activate: function () { refresh(); },
        onKey: function (key) {
            if (key === KEY.LEFT) {
                UI.back();
                return true;
            }
            return false;
        },
        hints: [['OK', 'Refresh'], ['◀', 'Back']]
    });
})();
