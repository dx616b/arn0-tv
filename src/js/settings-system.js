/* On-demand local companion resource monitor for Settings → System. */
(function () {
    'use strict';

    var $ = UI.$;
    var el = UI.el;
    var KEY = UI.KEY;
    var POLL_MS = 5000;
    // Process scans touch many /proc files, so keep them slower than basic resource samples.
    var PROCESS_POLL_MS = 10000;
    var DETAIL_SCROLL_STEP = 120;
    var live = false;
    var processProbePending = false;
    var processLastAt = 0;
    var liveTimer = null;
    var networkRetryTimer = null;
    var networkRetryUsed = false;
    var requestPending = false;
    var queuedRequest = false;
    var queuedForce = false;
    var revision = 0;
    var pageActive = false;
    var processSourceRow = $('system-info-process-source');
    var processSourceLabel = processSourceRow.querySelector('.setting-label');
    var appsRow = $('system-info-apps');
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

    function nextDetailScrollTop(current, viewportHeight, contentHeight, direction) {
        var maxScroll = Math.max(0, contentHeight - viewportHeight);
        return Math.max(0, Math.min(maxScroll, current + direction * DETAIL_SCROLL_STEP));
    }

    function scrollDetails(direction) {
        var body = $('system-info-body');
        var top = nextDetailScrollTop(body.scrollTop, body.clientHeight, body.scrollHeight, direction);
        if (typeof body.scrollTo === 'function') {
            try {
                body.scrollTo({ top: top, behavior: 'smooth' });
                return;
            } catch (e) { /* Older TV WebViews use the direct fallback. */ }
        }
        body.scrollTop = top;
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

    function ramUsage(memory) {
        if (!memory || typeof memory.totalBytes !== 'number' || typeof memory.availableBytes !== 'number' ||
                !isFinite(memory.totalBytes) || !isFinite(memory.availableBytes) ||
                memory.totalBytes <= 0 || memory.availableBytes < 0 || memory.availableBytes > memory.totalBytes) return null;
        var usedBytes = memory.totalBytes - memory.availableBytes;
        return { usedBytes: usedBytes, usedPercent: usedBytes * 100 / memory.totalBytes };
    }

    var metrics = {
        cpu: metricCard(summary, 'CPU'),
        ram: metricCard(summary, 'Used RAM'),
        storage: metricCard(summary, 'Free storage'),
        network: metricCard(summary, 'Network · down / up')
    };
    var gaugesData = {
        cpu: gaugeCard('CPU usage'),
        ram: gaugeCard('RAM usage')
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
    var cpuEmpty = el('p', 'resource-panel-empty', 'Per-core percentages appear after a second sample.');
    cpuPanel.appendChild(cpuEmpty);
    var cpuFoot = el('div', 'resource-panel-foot');
    var cpuLoad = el('span', 'resource-load');
    var cpuUptime = el('span', 'resource-uptime');
    var cpuThermal = el('span', 'resource-temperature hidden');
    cpuFoot.appendChild(cpuLoad);
    cpuFoot.appendChild(cpuUptime);
    cpuFoot.appendChild(cpuThermal);
    cpuPanel.appendChild(cpuFoot);

    var memoryPanel = panel('Compressed memory · ZRAM');
    var zramLogical = panelMetric(memoryPanel, 'Logical data');
    var zramPhysical = panelMetric(memoryPanel, 'RAM used');
    var zramRatio = panelMetric(memoryPanel, 'ZRAM logical / swap total');
    var swapAvailable = panelMetric(memoryPanel, 'Available swap');
    var memoryNote = el('p', 'resource-panel-note', 'Logical size can exceed the physical RAM it occupies.');
    memoryPanel.appendChild(memoryNote);
    function processPanel(title, emptyMessage) {
        var block = panel(title);
        var header = el('div', 'resource-process resource-process-header');
        header.appendChild(el('span', 'resource-process-rank', '#'));
        header.appendChild(el('span', 'resource-process-name', 'App / process'));
        header.appendChild(el('span', 'resource-process-ram', 'RAM'));
        header.appendChild(el('span', 'resource-process-cpu', 'CPU'));
        block.appendChild(header);
        var rows = [];
        for (var index = 0; index < 5; index++) {
            var row = el('div', 'resource-process hidden');
            var rank = el('span', 'resource-process-rank');
            var name = el('span', 'resource-process-name');
            var ram = el('span', 'resource-process-ram');
            var cpu = el('span', 'resource-process-cpu');
            row.appendChild(rank);
            row.appendChild(name);
            row.appendChild(ram);
            row.appendChild(cpu);
            block.appendChild(row);
            rows.push({ row: row, rank: rank, name: name, ram: ram, cpu: cpu });
        }
        var empty = el('p', 'resource-panel-empty', emptyMessage);
        block.appendChild(empty);
        var help = el('p', 'resource-panel-note', 'Names are process names, not app labels.');
        block.appendChild(help);
        return { panel: block, rows: rows, empty: empty, help: help };
    }
    var processRamPanel = processPanel('Top 5 by RAM', 'No readable process RAM readings yet.');
    var processCpuPanel = processPanel('Top 5 by CPU', 'CPU ranking appears after a second sample.');
    panels.appendChild(cpuPanel);
    panels.appendChild(memoryPanel);
    panels.appendChild(processRamPanel.panel);
    panels.appendChild(processCpuPanel.panel);

    var previousSample = null;

    function sourceNote(result) {
        if (result && result.ok) return 'Source: Arn0+ companion.';
        var reason = String(result && result.error || 'unavailable').replace(/[^a-z0-9-]/gi, '').slice(0, 64);
        var message = reason === 'system-http-404'
            ? 'Companion is older than this page; restart the TV after installing the update'
            : (reason === 'companion-timeout' ? 'Companion diagnostic request timed out'
                : 'Companion is not reachable on port 8123');
        return message + ' (' + reason + ').';
    }

    function corePercentages(current, previous) {
        if (!Array.isArray(current) || !Array.isArray(previous)) return [];
        return current.map(function (core) {
            var old = previous.filter(function (entry) { return entry.name === core.name; })[0];
            if (!old || !Array.isArray(core.counters) || !Array.isArray(old.counters)) {
                return { name: core.name, percent: null };
            }
            var deltas = core.counters.map(function (value, index) { return value - old.counters[index]; });
            if (!deltas.length || deltas.some(function (value) { return !isFinite(value) || value < 0; })) {
                return { name: core.name, percent: null };
            }
            var total = deltas.reduce(function (sum, value) { return sum + value; }, 0);
            var idle = (deltas[3] || 0) + (deltas[4] || 0);
            return { name: core.name, percent: total > 0 ? (total - idle) * 100 / total : null };
        });
    }

    function networkRates(current, previous, elapsedMs) {
        if (!Array.isArray(current)) return { interfaces: [], active: [], rx: null, tx: null };
        var names = current.filter(function (entry) { return entry.name !== 'lo'; })
            .map(function (entry) { return entry.name; });
        if (!Array.isArray(previous) || elapsedMs <= 0) {
            return { interfaces: names, active: [], rx: null, tx: null };
        }
        var rx = 0;
        var tx = 0;
        var samples = 0;
        var perInterface = [];
        current.forEach(function (entry) {
            if (entry.name === 'lo') return;
            var old = previous.filter(function (value) { return value.name === entry.name; })[0];
            if (!old || entry.rxBytes < old.rxBytes || entry.txBytes < old.txBytes) return;
            var rxRate = (entry.rxBytes - old.rxBytes) * 1000 / elapsedMs;
            var txRate = (entry.txBytes - old.txBytes) * 1000 / elapsedMs;
            rx += rxRate;
            tx += txRate;
            samples++;
            perInterface.push({ name: entry.name, rx: rxRate, tx: txRate });
        });
        return {
            interfaces: names,
            active: perInterface.filter(function (entry) { return entry.rx > 0 || entry.tx > 0; }),
            perInterface: perInterface,
            rx: samples ? rx : null,
            tx: samples ? tx : null
        };
    }

    function render(payload) {
        var stats = payload && payload.stats || {};
        var cpu = payload && payload.cpu;
        var cpuPercent = cpu && cpu.ok && typeof cpu.load === 'number' ? percent(cpu.load * 100) : null;
        var memory = stats.memory && stats.memory.ok && stats.memory.value;
        var ram = ramUsage(memory);
        var storage = stats.storage && stats.storage.ok && stats.storage.value;
        var currentAt = Date.now();
        var previous = previousSample;
        var elapsed = previous ? currentAt - previous.at : 0;
        var networkCounters = stats.network && stats.network.ok ? stats.network.value : [];
        var network = networkRates(networkCounters, previous && previous.network, elapsed);
        var coreCounters = stats.cpuCores && stats.cpuCores.ok ? stats.cpuCores.value : [];
        var cores = corePercentages(coreCounters, previous && previous.cores);
        previousSample = { at: currentAt, network: networkCounters, cores: coreCounters };

        var maxFrequency = stats.cpuMaxFrequency && stats.cpuMaxFrequency.ok && stats.cpuMaxFrequency.value;
        updateMetric(metrics.cpu, 'CPU', cpuPercent == null ? 'N/A' : Math.round(cpuPercent) + '%',
            [cpu && cpu.coreCount ? cpu.coreCount + ' cores' : '', maxFrequency
                ? 'Max ' + Math.round(maxFrequency.maxFrequencyMHz).toLocaleString() + ' MHz' : ''].filter(Boolean).join(' · ') || 'Companion reading');
        updateMetric(metrics.ram, 'RAM used / total', ram && memory
            ? SystemInfo.gbPair(ram.usedBytes, memory.totalBytes) : 'N/A',
            ram ? SystemInfo.bytes(memory.availableBytes) + ' available · ' + Math.round(ram.usedPercent) + '% used'
                : 'Unavailable from companion');
        var storageUsed = storage && typeof storage.usedBytes === 'number'
            ? storage.usedBytes : (storage ? storage.totalBytes - storage.availableBytes : null);
        updateMetric(metrics.storage, 'Storage used / total', storage
            ? SystemInfo.gbPair(storageUsed, storage.totalBytes) : 'N/A',
            storage ? SystemInfo.bytes(storage.availableBytes) + ' free · ' + Math.round(storage.usedPercent || 0) +
                '% used · ' + (storage.mount || '/opt') : 'Unavailable from companion');
        var networkDetail = network.active.length
            ? 'Traffic on ' + network.active.map(function (entry) { return entry.name; }).join(', ')
            : (network.interfaces.length ? 'Interfaces: ' + network.interfaces.join(', ') : 'Interfaces unavailable');
        updateMetric(metrics.network, 'Network · down / up',
            rate(network.rx) + ' ↓ / ' + rate(network.tx) + ' ↑', networkDetail);

        var cpuValue = cpuPercent == null ? null : Math.round(cpuPercent);
        setText(gaugesData.cpu.value, cpuValue == null ? 'N/A' : cpuValue + '%');
        gaugesData.cpu.fill.style.width = (cpuValue == null ? 0 : cpuValue) + '%';
        var ramPercent = ram ? Math.round(ram.usedPercent) : null;
        setText(gaugesData.ram.value, ramPercent == null ? 'N/A' : ramPercent + '% used');
        gaugesData.ram.fill.style.width = (ramPercent == null ? 0 : ramPercent) + '%';

        cpuEmpty.classList.toggle('hidden', cores.some(function (core) { return core.percent != null; }));
        cpuRows.forEach(function (item, index) {
            var core = cores[index];
            item.row.classList.toggle('hidden', !core);
            if (!core) return;
            setText(item.name, String(core.name || 'CPU' + index).toUpperCase());
            var corePercent = percent(core.percent);
            item.fill.style.width = (corePercent == null ? 0 : corePercent) + '%';
            setText(item.value, corePercent == null ? 'N/A' : Math.round(corePercent) + '%');
        });
        setText(cpuLoad, 'Load 1 / 5 / 15 min: ' + (stats.loadAverage && stats.loadAverage.ok
            ? stats.loadAverage.value.map(function (value) { return value.toFixed(2); }).join(' / ') : 'N/A'));
        setText(cpuUptime, 'Uptime: ' + uptime(stats.uptimeSeconds && stats.uptimeSeconds.ok
            ? stats.uptimeSeconds.value : null));
        var temperature = stats.temperature && stats.temperature.ok && stats.temperature.value[0];
        cpuThermal.classList.toggle('hidden', !temperature);
        setText(cpuThermal, temperature ? 'Temperature: ' + Math.round(temperature.temperatureC) + ' °C' : '');

        var swapTotal = memory && memory.swapTotalBytes;
        var swapFree = memory && memory.swapFreeBytes;
        var zramDevices = stats.zram && stats.zram.ok ? stats.zram.value : [];
        var zramLogicalBytes = zramDevices.reduce(function (sum, entry) { return sum + entry.logicalBytes; }, 0);
        var zramPhysicalBytes = zramDevices.reduce(function (sum, entry) { return sum + entry.physicalBytes; }, 0);
        var zramCompressedBytes = zramDevices.reduce(function (sum, entry) { return sum + entry.compressedBytes; }, 0);
        var hasZram = zramDevices.length > 0;
        setText(zramLogical, hasZram ? SystemInfo.bytes(zramLogicalBytes) : 'N/A');
        setText(zramPhysical, hasZram ? SystemInfo.bytes(zramPhysicalBytes) : 'N/A');
        setText(zramRatio, hasZram && swapTotal > 0 ? SystemInfo.gbPair(zramLogicalBytes, swapTotal) : 'N/A');
        setText(swapAvailable, swapTotal == null ? 'N/A' : (swapTotal > 0 && swapFree != null
            ? SystemInfo.bytes(swapFree) + ' / ' + SystemInfo.bytes(swapTotal) : 'Off'));
        setText(memoryNote, hasZram
            ? 'ZRAM devices: ' + zramDevices.map(function (entry) { return entry.name; }).join(', ') +
                ' · compressed ' + SystemInfo.bytes(zramCompressedBytes)
            : 'ZRAM compression details are unavailable from this companion.');

        setText(note, sourceNote({ ok: true }));
        setText(updated, (live ? 'Live updates on' : 'Live updates off') + ' · Last sample · ' + new Date().toLocaleTimeString());
        return network.rx != null || network.tx != null;
    }

    function processDisplayName(entry, apps) {
        var appId = String(entry && entry.appId || '');
        var processName = String(entry && entry.name || 'Unknown process');
        if (!Array.isArray(apps)) return appId || processName;
        var matches = apps.filter(function (app) {
            var id = String(app && app.id || '');
            if (!id) return false;
            return (appId && id === appId) || (!appId && (id.length > 15 ? id.slice(0, 15) : id) === processName);
        });
        return matches.length === 1 ? (matches[0].name || matches[0].id) : (appId || processName);
    }

    function rankVetroProcesses(payload) {
        var groups = {};
        var processes = payload && Array.isArray(payload.processes) ? payload.processes : [];
        processes.forEach(function (entry) {
            if (!entry || typeof entry.name !== 'string') return;
            var appId = typeof entry.appId === 'string' ? entry.appId : '';
            var key = appId ? 'app:' + appId : 'process:' + entry.name;
            var group = groups[key] || (groups[key] = {
                name: entry.name, appId: appId || null, rssBytes: 0, cpuPercent: 0,
                hasRss: false, hasCpu: false
            });
            if (typeof entry.rssBytes === 'number' && isFinite(entry.rssBytes) && entry.rssBytes >= 0) {
                group.rssBytes += entry.rssBytes;
                group.hasRss = true;
            }
            if (typeof entry.cpuPercent === 'number' && isFinite(entry.cpuPercent) && entry.cpuPercent >= 0) {
                group.cpuPercent += entry.cpuPercent;
                group.hasCpu = true;
            }
        });
        var all = Object.keys(groups).map(function (key) {
            var group = groups[key];
            return {
                name: group.name,
                appId: group.appId,
                rssBytes: group.hasRss ? group.rssBytes : null,
                cpuPercent: group.hasCpu ? group.cpuPercent : null
            };
        });
        return {
            totalMemoryBytes: payload && payload.totalMemoryBytes,
            topByRss: all.filter(function (entry) { return entry.rssBytes != null; })
                .sort(function (a, b) { return b.rssBytes - a.rssBytes; }).slice(0, 5),
            topByCpu: all.filter(function (entry) { return entry.cpuPercent != null; })
                .sort(function (a, b) { return b.cpuPercent - a.cpuPercent; }).slice(0, 5),
            cpuIntervalAvailable: all.some(function (entry) { return entry.cpuPercent != null; })
        };
    }

    function renderProcesses(result) {
        var rawPayload = result && result.ok && result.value && result.value.ok ? result.value.value : null;
        var source = result && result.source || 'local';
        var payload = source === 'vetro' ? rankVetroProcesses(rawPayload) : rawPayload;
        var installedApps = window.Home && typeof Home.apps === 'function' ? Home.apps() : [];
        var ramEntries = payload && Array.isArray(payload.topByRss) ? payload.topByRss : [];
        var cpuEntries = payload && Array.isArray(payload.topByCpu) ? payload.topByCpu : [];
        function renderRows(rows, empty, entries) {
            empty.classList.toggle('hidden', entries.length > 0);
            rows.forEach(function (item, index) {
                var entry = entries[index];
                item.row.classList.toggle('hidden', !entry);
                if (!entry) return;
                setText(item.rank, String(index + 1));
                setText(item.name, processDisplayName(entry, installedApps));
                var percentUsed = typeof entry.rssBytes === 'number' && payload.totalMemoryBytes > 0
                    ? ' (' + (entry.rssBytes * 100 / payload.totalMemoryBytes).toFixed(1) + '%)' : '';
                setText(item.ram, entry.rssBytes == null ? 'N/A' : SystemInfo.bytes(entry.rssBytes) + percentUsed);
                setText(item.cpu, typeof entry.cpuPercent === 'number' ? entry.cpuPercent.toFixed(1) + '%' : 'N/A');
            });
        }
        renderRows(processRamPanel.rows, processRamPanel.empty, ramEntries);
        renderRows(processCpuPanel.rows, processCpuPanel.empty, cpuEntries);
        if (!cpuEntries.length) {
            setText(processCpuPanel.empty, payload && !payload.cpuIntervalAvailable
                ? 'CPU ranking appears after the next sample.' : 'No readable process CPU counters.');
        }
        var detail;
        if (source === 'vetro') {
            detail = 'Source: Vetro · apps grouped by ID when available.';
        } else if (source === 'local-fallback') {
            detail = 'Vetro unavailable (' + String(result.vetroError || 'unavailable') + '); using Arn0+ local process data.';
        } else if (payload) {
            detail = 'Readable RAM stats: ' + payload.otherMemoryReadable + ' of ' +
                payload.checkedOtherProcesses + ' checked' + (payload.scanLimited ? ' (scan capped)' : '') +
                ' · process names only; app IDs not mapped';
        } else {
            detail = source === 'unavailable' && result.vetroError
                ? 'Vetro unavailable (' + result.vetroError + '); local process data is unavailable.'
                : 'Process readings are unavailable from the selected source.';
        }
        setText(processRamPanel.help, detail);
        setText(processCpuPanel.help, detail);
    }

    function processSource() {
        var vetro = Prefs.get().vetro || {};
        return vetro.processRanking === true ? 'vetro' : 'local';
    }

    function updateProcessSourceLabel() {
        var vetro = Prefs.get().vetro || {};
        var label = vetro.processRanking !== true ? 'Off' : (vetro.enabled === true ? 'On' : 'Paused · Vetro off');
        setText(processSourceLabel, 'Vetro rankings · ' + label);
    }

    function toggleVetroRankings() {
        var vetro = Prefs.get().vetro;
        var enable = vetro.processRanking !== true;
        if (enable && vetro.enabled !== true) {
            UI.menu('Enable Vetro integration?', [
                { label: 'Open Vetro integration', run: function () { UI.show('vetro-settings'); } },
                { label: 'Cancel', kind: 'action' }
            ], { detail: 'Enable Vetro centrally before using it for app rankings.' });
            return;
        }
        vetro.processRanking = enable;
        if (!Prefs.save()) {
            UI.toast('Could not save Vetro ranking setting');
            return;
        }
        updateProcessSourceLabel();
        UI.toast(enable ? 'Vetro app rankings enabled' : 'Vetro app rankings disabled');
        if (live) {
            processLastAt = 0;
            refreshProcesses(true);
        }
    }

    var APP_MESSAGES = {
        'shard-outdated': 'Update the Arn0+ Shard in Vetro to 0.2.0 or newer',
        'no-shard': 'Install the Arn0+ Shard in Vetro first',
        'shard-off': 'Switch the Arn0+ Shard on in Vetro',
        'vetro-not-found': 'Vetro was not found',
        'protected-app': 'This app is protected and cannot be controlled',
        'agent-unavailable': 'Vetro\'s root agent is not available',
        'vetro-disabled': 'Turn on Vetro integration first'
    };
    var APP_VERBS = { start: 'Started', stop: 'Stopped', restart: 'Restarted' };

    function appReason(reason) {
        return APP_MESSAGES[reason] || 'Vetro could not do that (' + String(reason || 'unavailable') + ')';
    }

    function ownAppId() {
        try { return tizen.application.getCurrentApplication().appInfo.id; } catch (e) { return ''; }
    }

    function appName(id, installed) {
        for (var i = 0; i < installed.length; i++) {
            if (installed[i].id === id) return installed[i].name || id;
        }
        return id;
    }

    function controllable(id) {
        return id !== ownAppId() && !/arn0|vetro/i.test(id) && !/^(org\.tizen|com\.samsung)\./i.test(id);
    }

    function runAppAction(action, id, name) {
        UI.toast((action === 'restart' ? 'Restarting ' : (action === 'stop' ? 'Stopping ' : 'Starting ')) + name + '…');
        SystemInfo.vetroAppAction(action, id).then(function (result) {
            UI.toast(result.ok ? APP_VERBS[action] + ' ' + name : appReason(result.reason));
            if (result.ok && live) { processLastAt = 0; setTimeout(function () { refreshProcesses(true); }, 1500); }
        });
    }

    function chooseAppAction(id, name, running) {
        var items = [];
        if (running) {
            items.push({ label: 'Restart', kind: 'action', run: function () { runAppAction('restart', id, name); } });
            items.push({ label: 'Stop', kind: 'danger', run: function () { runAppAction('stop', id, name); } });
        } else {
            items.push({ label: 'Start', kind: 'action', run: function () { runAppAction('start', id, name); } });
        }
        items.push({ label: 'Cancel', kind: 'action', current: true });
        UI.menu(name, items, { detail: id });
    }

    function showStartableApps(installed) {
        var list = installed.filter(function (app) { return app && app.id && controllable(app.id); })
            .sort(function (a, b) { return String(a.name || a.id).localeCompare(String(b.name || b.id)); })
            .slice(0, 60)
            .map(function (app) {
                return { label: app.name || app.id, kind: 'action', run: function () { chooseAppAction(app.id, app.name || app.id, false); } };
            });
        if (!list.length) { UI.toast('No installed apps to start'); return; }
        UI.menu('Start an app', list);
    }

    function manageApps() {
        var vetro = Prefs.get().vetro || {};
        if (vetro.enabled !== true) {
            UI.menu('Enable Vetro integration?', [
                { label: 'Open Vetro integration', run: function () { UI.show('vetro-settings'); } },
                { label: 'Cancel', kind: 'action' }
            ], { detail: 'Managing apps needs Vetro and the Arn0+ Shard (0.2.0 or newer).' });
            return;
        }
        UI.toast('Asking Vetro for running apps…');
        SystemInfo.vetroStatus().then(function (status) {
            if (!status.ok) return { ok: false, reason: status.reason };
            var version = String(status.value && status.value.version || '0').split('.').map(Number);
            if (!(version[0] > 0 || version[1] >= 2)) return { ok: false, reason: 'shard-outdated' };
            return SystemInfo.vetroApps();
        }).then(function (result) {
            if (!result.ok) { UI.toast(appReason(result.reason)); return; }
            var installed = window.Home && typeof Home.apps === 'function' ? Home.apps() : [];
            var items = result.apps.filter(controllable).map(function (id) {
                var name = appName(id, installed);
                return { label: name, value: name === id ? '' : id, kind: 'action', run: function () { chooseAppAction(id, name, true); } };
            });
            items.push({ label: 'Start an app…', kind: 'action', run: function () { showStartableApps(installed); } });
            UI.menu('Manage apps', items, { detail: items.length > 1 ? 'Running apps' : 'No controllable running apps' });
        });
    }

    function refreshProcesses(force) {
        if (!live || !pageActive || !UI.isVisible('system-info') || processProbePending) return;
        var now = Date.now();
        if (!force && now - processLastAt < PROCESS_POLL_MS) return;
        processLastAt = now;
        processProbePending = true;
        var requestRevision = revision;
        var requestedSource = processSource();
        SystemInfo.processVisibility(requestedSource).then(function (result) {
            if (requestRevision === revision && requestedSource === processSource() && live && pageActive && UI.isVisible('system-info')) {
                renderProcesses(result);
            }
        }).catch(function () {
            if (requestRevision === revision && requestedSource === processSource() && live && pageActive && UI.isVisible('system-info')) {
                renderProcesses({ ok: false });
            }
        }).then(function () {
            processProbePending = false;
            if (requestedSource !== processSource() && live && pageActive && UI.isVisible('system-info')) refreshProcesses(true);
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
        setText(note, 'Reading local system resources…');
        var requestRevision = revision;
        SystemInfo.localSystemStats().then(function (result) {
            if (requestRevision !== revision || !pageActive || !UI.isVisible('system-info')) return;
            if (!result || !result.ok) {
                setText(note, sourceNote(result));
                return;
            }
            var hasRates = render(result.value);
            if (live && !hasRates && !networkRetryUsed) {
                networkRetryUsed = true;
                networkRetryTimer = setTimeout(function () {
                    networkRetryTimer = null;
                    if (live && pageActive && UI.isVisible('system-info')) refresh(true);
                }, 1500);
            }
        }).catch(function (error) {
            if (requestRevision !== revision || !pageActive || !UI.isVisible('system-info')) return;
            setText(note, sourceNote({ error: String(error && error.message || 'companion-unavailable') }));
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
        previousSample = null;
        processLastAt = 0;
        networkRetryUsed = false;
        setText(refreshLabel, 'Stop live');
        refresh(true);
        refreshProcesses(true);
        liveTimer = setInterval(function () {
            if (document.hidden || !UI.isVisible('system-info')) {
                pageActive = false;
                stopLive();
                return;
            }
            refresh(true);
            refreshProcesses(false);
        }, POLL_MS);
    }

    appsRow._item = { kind: 'manage-apps' };
    processSourceRow._item = { kind: 'process-source' };
    refreshRow._item = { kind: 'resource-refresh' };
    UI.register('system-info', {
        el: $('system-info'),
        wrap: false,
        rows: function () { return [[appsRow, processSourceRow, refreshRow]]; },
        onFocus: function () { UI.refreshHints(); },
        onShow: function () {
            stopLive();
            previousSample = null;
            pageActive = true;
            updateProcessSourceLabel();
            $('system-info-body').scrollTop = 0;
            setText(updated, 'Live updates off');
            setText(note, 'Toggle Vetro rankings if desired, then press Start live to sample.');
        },
        onBack: function () { stopLive(); pageActive = false; return false; },
        activate: function (item) {
            if (item.kind === 'manage-apps') manageApps();
            else if (item.kind === 'process-source') toggleVetroRankings();
            else startLive();
        },
        onKey: function (key) {
            if (key === KEY.UP || key === KEY.DOWN) {
                scrollDetails(key === KEY.UP ? -1 : 1);
                return true;
            }
            if (key === KEY.LEFT && UI.atRowStart()) {
                UI.back();
                return true;
            }
            return false;
        },
        hints: function () {
            var focused = document.querySelector('#system-info .focused');
            return focused === appsRow
                ? [['OK', 'Manage apps'], ['◀', 'Back']]
                : focused === processSourceRow
                ? [['OK', 'Toggle Vetro'], ['◀', 'Back']]
                : [['OK', 'Start / Stop'], ['◀', 'Back']];
        }
    });
    document.addEventListener('visibilitychange', function () {
        if (document.hidden && live) stopLive();
    });
})();
