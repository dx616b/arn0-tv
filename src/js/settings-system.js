/* On-demand CPU, memory, swap, ZRAM and storage details for Settings → System. */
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
        return row;
    }

    function addNote(text) {
        values.appendChild(el('p', 'setting-note muted', text));
    }

    function render(snap) {
        values.innerHTML = '';
        var block = el('div', 'setting-block');
        block.appendChild(el('h2', '', 'TV resources'));

        var cpu = snap.cpu && snap.cpu.ok && snap.cpu.value && typeof snap.cpu.value.load === 'number'
            ? SystemInfo.pct(snap.cpu.value.load) : 'N/A';
        block.appendChild(item('CPU load', cpu));

        var memoryStatus = snap.memory && snap.memory.ok && snap.memory.value && snap.memory.value.status;
        var ram = snap.vetroMemory
            ? SystemInfo.gbPair(snap.vetroMemory.usedBytes, snap.vetroMemory.totalBytes)
            : (memoryStatus ? memoryStatus.charAt(0) + memoryStatus.slice(1).toLowerCase() : 'N/A');
        block.appendChild(item('Memory', ram));

        if (snap.vetroMemory) {
            block.appendChild(item('RAM available', SystemInfo.bytes(snap.vetroMemory.availableBytes)));
        }

        var swap = snap.vetroResources && snap.vetroResources.swap;
        var swapValue = !swap ? 'N/A' : (swap.totalBytes === 0 ? 'Off' : SystemInfo.gbPair(swap.usedBytes, swap.totalBytes));
        block.appendChild(item('Swap', swapValue));

        var zram = snap.vetroResources && snap.vetroResources.zram;
        var zramValue = zram
            ? SystemInfo.bytes(zram.physicalBytes) + ' physical · ' + SystemInfo.bytes(zram.logicalBytes) + ' logical'
            : 'N/A';
        block.appendChild(item('ZRAM', zramValue));

        var units = snap.storage && snap.storage.ok && snap.storage.value && snap.storage.value.units || [];
        var unit = units[0];
        var hasStorage = unit && typeof unit.capacity === 'number' && typeof unit.availableCapacity === 'number'
            && unit.capacity > 0;
        block.appendChild(item('Storage', hasStorage
            ? SystemInfo.gbPair(unit.capacity - unit.availableCapacity, unit.capacity)
            : 'N/A'));

        values.appendChild(block);
        addNote('Vetro supplies RAM, swap and ZRAM when reachable. The TV memory status is the RAM fallback.');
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
