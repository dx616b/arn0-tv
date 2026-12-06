/* On-demand CPU, temperature, memory, swap, ZRAM, storage and network details for Settings → System. */
(function () {
    'use strict';

    var $ = UI.$;
    var el = UI.el;
    var KEY = UI.KEY;
    var revision = 0;
    var values = $('system-info-values');
    var note = $('system-info-note');
    var refreshRow = $('system-info-refresh');

    function card(label, value, detail) {
        var block = el('div', 'resource-card');
        block.appendChild(el('div', 'resource-label', label));
        block.appendChild(el('div', 'resource-value', value));
        if (detail) block.appendChild(el('div', 'resource-detail', detail));
        return block;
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

    function render(snap) {
        values.innerHTML = '';
        var vetro = snap.vetroResources || {};
        var tizenCpu = snap.cpu && snap.cpu.ok && snap.cpu.value && typeof snap.cpu.value.load === 'number'
            ? Math.round(snap.cpu.value.load * 100) + '%' : 'N/A';
        var cpu = typeof vetro.cpuPercent === 'number' ? Math.round(vetro.cpuPercent) + '%' : tizenCpu;
        var cpuDetails = [];
        if (vetro.coreCount) cpuDetails.push(vetro.coreCount + ' cores');
        if (typeof vetro.frequencyMHz === 'number') cpuDetails.push(Math.round(vetro.frequencyMHz).toLocaleString() + ' MHz');
        values.appendChild(card('CPU', cpu, cpuDetails.join(' · ') || 'Overall load'));

        var coreText = vetro.cores && vetro.cores.length
            ? vetro.cores.map(function (core) {
                return core.name + ' ' + (typeof core.percent === 'number' ? Math.round(core.percent) + '%' : 'N/A');
            }).join(' · ')
            : 'N/A';
        values.appendChild(card('CPU by core', coreText, 'Per-core load'));
        values.appendChild(card('Temperature', typeof vetro.temperatureC === 'number'
            ? Math.round(vetro.temperatureC) + ' °C' : 'N/A', 'SoC temperature'));

        var memoryStatus = snap.memory && snap.memory.ok && snap.memory.value && snap.memory.value.status;
        var memoryValue = snap.vetroMemory
            ? SystemInfo.gbPair(snap.vetroMemory.usedBytes, snap.vetroMemory.totalBytes)
            : (memoryStatus ? memoryStatus.charAt(0) + memoryStatus.slice(1).toLowerCase() : 'N/A');
        values.appendChild(card('Memory', memoryValue,
            snap.vetroMemory ? SystemInfo.bytes(snap.vetroMemory.availableBytes) + ' available' : 'TV status fallback'));

        var swap = vetro.swap;
        var swapValue = !swap ? 'N/A' : (swap.totalBytes === 0 ? 'Off' : SystemInfo.gbPair(swap.usedBytes, swap.totalBytes));
        values.appendChild(card('Swap', swapValue, swap ? 'Used / total' : 'Vetro only'));

        var zram = vetro.zram;
        var zramValue = zram
            ? SystemInfo.bytes(zram.physicalBytes) + ' physical · ' + SystemInfo.bytes(zram.logicalBytes) + ' logical'
            : 'N/A';
        values.appendChild(card('ZRAM', zramValue, 'Compressed memory'));

        var storage = vetro.storage;
        if (storage) {
            var storageDetail = storage.mount || '';
            if (typeof storage.usedPercent === 'number') {
                storageDetail += (storageDetail ? ' · ' : '') + Math.round(storage.usedPercent) + '% used';
            }
            values.appendChild(card('Free storage', SystemInfo.bytes(storage.availableBytes), storageDetail));
        } else {
            var units = snap.storage && snap.storage.ok && snap.storage.value && snap.storage.value.units || [];
            var unit = units[0];
            var hasStorage = unit && typeof unit.capacity === 'number' && typeof unit.availableCapacity === 'number'
                && unit.capacity > 0;
            values.appendChild(card('Storage', hasStorage
                ? SystemInfo.gbPair(unit.capacity - unit.availableCapacity, unit.capacity)
                : 'N/A', 'TV storage'));
        }

        var network = vetro.network || [];
        var rxValues = network.filter(function (entry) { return typeof entry.rxPerSecond === 'number'; });
        var txValues = network.filter(function (entry) { return typeof entry.txPerSecond === 'number'; });
        var rx = rxValues.reduce(function (sum, entry) { return sum + entry.rxPerSecond; }, 0);
        var tx = txValues.reduce(function (sum, entry) { return sum + entry.txPerSecond; }, 0);
        var networkValue = (rxValues.length ? rate(rx) + ' down' : 'N/A') + ' · ' +
            (txValues.length ? rate(tx) + ' up' : 'N/A');
        var interfaces = network.map(function (entry) { return entry.name; }).join(' · ');
        values.appendChild(card('Network', networkValue, interfaces || 'Vetro only'));

        values.appendChild(card('Load average', vetro.loadAverage
            ? vetro.loadAverage.map(function (value) { return value.toFixed(2); }).join(' / ')
            : 'N/A', '1 / 5 / 15 min'));
        values.appendChild(card('Uptime', uptime(vetro.uptimeSeconds), 'Since boot'));

        note.textContent = 'Vetro supplies detailed metrics when reachable. The TV memory status is the RAM fallback.';
        var refresh = $('system-info-updated');
        if (refresh) refresh.textContent = 'Updated ' + new Date().toLocaleTimeString();
    }

    function hasNetworkRates(snap) {
        var network = snap && snap.vetroResources && snap.vetroResources.network || [];
        return network.some(function (entry) {
            return typeof entry.rxPerSecond === 'number' || typeof entry.txPerSecond === 'number';
        });
    }

    function refresh() {
        var current = ++revision;
        values.innerHTML = '';
        note.textContent = 'Reading resource details…';
        var updated = $('system-info-updated');
        if (updated) updated.textContent = '';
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
            values.innerHTML = '';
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
