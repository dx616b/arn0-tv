/* On-demand CPU, temperature, memory, swap, ZRAM, storage and network details for Settings → System. */
(function () {
    'use strict';

    var $ = UI.$;
    var el = UI.el;
    var KEY = UI.KEY;
    var revision = 0;
    var values = $('system-info-values');
    var refreshRow = $('system-info-refresh');

    function item(label, value) {
        var row = el('div', 'setting-row');
        row.appendChild(el('span', 'setting-label', label));
        row.appendChild(el('span', 'setting-value', value));
        row._item = { kind: 'resource-value' };
        return row;
    }

    function addNote(text) {
        values.appendChild(el('p', 'setting-note muted', text));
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
        var block = el('div', 'setting-block');
        block.appendChild(el('h2', '', 'TV resources'));

        var vetro = snap.vetroResources || {};
        var tizenCpu = snap.cpu && snap.cpu.ok && snap.cpu.value && typeof snap.cpu.value.load === 'number'
            ? SystemInfo.pct(snap.cpu.value.load) : 'N/A';
        var cpu = typeof vetro.cpuPercent === 'number' ? Math.round(vetro.cpuPercent) + '%' : tizenCpu;
        block.appendChild(item('CPU load', cpu));

        var cpuDetails = [];
        if (vetro.coreCount) cpuDetails.push(vetro.coreCount + ' cores');
        if (typeof vetro.frequencyMHz === 'number') cpuDetails.push(Math.round(vetro.frequencyMHz).toLocaleString() + ' MHz');
        if (cpuDetails.length) block.appendChild(item('CPU', cpuDetails.join(' · ')));
        if (vetro.cores && vetro.cores.length) {
            block.appendChild(item('CPU by core', vetro.cores.map(function (core) {
                return core.name + ' ' + (typeof core.percent === 'number' ? Math.round(core.percent) + '%' : 'N/A');
            }).join(' · ')));
        }
        block.appendChild(item('Temperature', typeof vetro.temperatureC === 'number'
            ? Math.round(vetro.temperatureC) + ' °C' : 'N/A'));

        var memoryStatus = snap.memory && snap.memory.ok && snap.memory.value && snap.memory.value.status;
        var ram = snap.vetroMemory
            ? SystemInfo.gbPair(snap.vetroMemory.usedBytes, snap.vetroMemory.totalBytes)
            : (memoryStatus ? memoryStatus.charAt(0) + memoryStatus.slice(1).toLowerCase() : 'N/A');
        block.appendChild(item('Memory', ram));
        if (snap.vetroMemory) block.appendChild(item('RAM available', SystemInfo.bytes(snap.vetroMemory.availableBytes)));

        var swap = vetro.swap;
        var swapValue = !swap ? 'N/A' : (swap.totalBytes === 0 ? 'Off' : SystemInfo.gbPair(swap.usedBytes, swap.totalBytes));
        block.appendChild(item('Swap', swapValue));

        var zram = vetro.zram;
        var zramValue = zram
            ? SystemInfo.bytes(zram.physicalBytes) + ' physical · ' + SystemInfo.bytes(zram.logicalBytes) + ' logical'
            : 'N/A';
        block.appendChild(item('ZRAM', zramValue));

        var storage = vetro.storage;
        if (storage) {
            var storageValue = SystemInfo.bytes(storage.availableBytes) + ' free';
            if (storage.mount) storageValue += ' · ' + storage.mount;
            if (typeof storage.usedPercent === 'number') storageValue += ' · ' + Math.round(storage.usedPercent) + '% used';
            block.appendChild(item('Storage', storageValue));
        } else {
            var units = snap.storage && snap.storage.ok && snap.storage.value && snap.storage.value.units || [];
            var unit = units[0];
            var hasStorage = unit && typeof unit.capacity === 'number' && typeof unit.availableCapacity === 'number'
                && unit.capacity > 0;
            block.appendChild(item('Storage', hasStorage
                ? SystemInfo.gbPair(unit.capacity - unit.availableCapacity, unit.capacity)
                : 'N/A'));
        }

        var network = vetro.network || [];
        if (network.length) {
            var rxValues = network.filter(function (entry) { return typeof entry.rxPerSecond === 'number'; });
            var txValues = network.filter(function (entry) { return typeof entry.txPerSecond === 'number'; });
            var rx = rxValues.reduce(function (sum, entry) { return sum + entry.rxPerSecond; }, 0);
            var tx = txValues.reduce(function (sum, entry) { return sum + entry.txPerSecond; }, 0);
            block.appendChild(item('Network · down/up',
                (rxValues.length ? rate(rx) : 'N/A') + ' / ' + (txValues.length ? rate(tx) : 'N/A')));
            block.appendChild(item('Interfaces', network.map(function (entry) { return entry.name; }).join(' · ')));
        }
        if (vetro.loadAverage) {
            block.appendChild(item('Load average · 1/5/15 min', vetro.loadAverage.map(function (value) {
                return value.toFixed(2);
            }).join(' / ')));
        }
        if (typeof vetro.uptimeSeconds === 'number') block.appendChild(item('Uptime', uptime(vetro.uptimeSeconds)));

        values.appendChild(block);
        addNote('Vetro supplies detailed metrics when reachable. The TV memory status is the RAM fallback.');
        addNote('Updated ' + new Date().toLocaleTimeString());
    }

    function refresh() {
        var current = ++revision;
        values.innerHTML = '';
        addNote('Reading resource details…');
        SystemInfo.snapshot().then(function (snap) {
            if (current !== revision || !UI.isVisible('system-info')) return;
            render(snap);
            UI.refresh();
        }).catch(function () {
            if (current !== revision || !UI.isVisible('system-info')) return;
            values.innerHTML = '';
            addNote('Resource details are unavailable.');
            UI.refresh();
        });
    }

    refreshRow._item = { kind: 'resource-refresh' };
    UI.register('system-info', {
        el: $('system-info'),
        wrap: false,
        rows: function () {
            var rows = [[refreshRow]];
            Array.prototype.slice.call(values.querySelectorAll('.setting-row')).forEach(function (row) {
                if (row._item) rows.push([row]);
            });
            return rows;
        },
        onShow: function () {
            $('system-info-body').scrollTop = 0;
            refresh();
        },
        onFocus: function () { UI.refreshHints(); },
        activate: function (item) { if (item && item.kind === 'resource-refresh') refresh(); },
        onKey: function (key) {
            if (key === KEY.LEFT) {
                UI.back();
                return true;
            }
            return false;
        },
        hints: function () {
            var focused = document.querySelector('#system-info .focused');
            if (focused && focused._item && focused._item.kind === 'resource-refresh') {
                return [['OK', 'Refresh'], ['▼', 'More'], ['◀', 'Back']];
            }
            return [['▲▼', 'Scroll'], ['◀', 'Back']];
        }
    });
})();
