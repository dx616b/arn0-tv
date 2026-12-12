'use strict';

var fs = require('fs');
var MEMORY_PATH = '/proc/meminfo';
var STORAGE_PATH = '/opt';
var STAT_PATH = '/proc/stat';
var LOAD_PATH = '/proc/loadavg';
var UPTIME_PATH = '/proc/uptime';
var NETWORK_PATH = '/proc/net/dev';
var SWAP_PATH = '/proc/swaps';
var CPU_FREQ_PATH = '/sys/devices/system/cpu/cpufreq/policy0/scaling_cur_freq';
var CPU_FREQ_FALLBACK_PATH = '/sys/devices/system/cpu/cpufreq/policy0/cpuinfo_cur_freq';
var THERMAL_PATH = '/sys/class/thermal';
var SOC_PATH = '/sys/devices/platform/soc';
var THERMAL_DEVICE_RE = /thermal$/;
var MAX_PROCESS_SCAN = 512;

function finite(value) {
    return typeof value === 'number' && isFinite(value) && value >= 0;
}

function result(value, reason) {
    return value == null ? { ok: false, reason: reason || 'unavailable' } : { ok: true, value: value };
}

function readText(fsModule, path) {
    try { return fsModule.readFileSync(path, 'utf8'); }
    catch (e) { return null; }
}

function parseMeminfo(text) {
    var counters = {};
    String(text || '').split(/\r?\n/).forEach(function (line) {
        var match = /^(MemTotal|MemAvailable|MemFree|Buffers|Cached|SwapTotal|SwapFree):\s+(\d+)\s+kB$/.exec(line);
        if (match) counters[match[1]] = Number(match[2]) * 1024;
    });
    var totalBytes = counters.MemTotal;
    var availableBytes = counters.MemAvailable;
    if (!finite(availableBytes)) {
        availableBytes = (counters.MemFree || 0) + (counters.Buffers || 0) + (counters.Cached || 0);
    }
    if (!finite(totalBytes) || totalBytes <= 0 || !finite(availableBytes)) return null;
    availableBytes = Math.min(totalBytes, availableBytes);
    var availableRatio = availableBytes / totalBytes;
    return {
        totalBytes: totalBytes,
        availableBytes: availableBytes,
        usedBytes: totalBytes - availableBytes,
        status: availableRatio <= 0.05 ? 'CRITICAL' : (availableRatio <= 0.15 ? 'WARNING' : 'NORMAL'),
        swapTotalBytes: finite(counters.SwapTotal) ? counters.SwapTotal : null,
        swapFreeBytes: finite(counters.SwapFree) ? counters.SwapFree : null
    };
}

function parseStatfs(stats, mount) {
    if (!stats) return null;
    var blockSize = Number(stats.bsize || stats.frsize);
    var blocks = Number(stats.blocks);
    var freeBlocks = Number(stats.bavail != null ? stats.bavail : stats.bfree);
    if (!finite(blockSize) || blockSize <= 0 || !finite(blocks) || blocks <= 0 ||
            !finite(freeBlocks) || freeBlocks > blocks) return null;
    var totalBytes = blockSize * blocks;
    var availableBytes = blockSize * freeBlocks;
    if (!finite(totalBytes) || !finite(availableBytes) || totalBytes <= 0) return null;
    return {
        totalBytes: totalBytes,
        availableBytes: availableBytes,
        usedBytes: Math.max(0, totalBytes - availableBytes),
        usedPercent: Math.round((totalBytes - availableBytes) * 100 / totalBytes),
        mount: mount
    };
}

function parseLoadAverage(text) {
    var values = String(text || '').trim().split(/\s+/).slice(0, 3).map(Number);
    return values.length === 3 && values.every(finite) ? values : null;
}

function parseUptime(text) {
    var value = Number(String(text || '').trim().split(/\s+/)[0]);
    return finite(value) ? value : null;
}

function parseCpuCores(text) {
    return String(text || '').split(/\r?\n/).map(function (line) {
        var match = /^cpu(\d+)\s+(.+)$/.exec(line);
        if (!match) return null;
        var counters = match[2].trim().split(/\s+/).slice(0, 8).map(Number);
        if (counters.length < 4 || !counters.every(finite)) return null;
        return { name: 'cpu' + match[1], counters: counters };
    }).filter(Boolean).slice(0, 128);
}

function parseAggregateCpu(text) {
    var match = /^cpu\s+([^\n]+)/m.exec(String(text || ''));
    if (!match) return null;
    var counters = match[1].trim().split(/\s+/).slice(0, 8).map(Number);
    if (counters.length < 4 || !counters.every(finite)) return null;
    return counters.reduce(function (sum, value) { return sum + value; }, 0);
}

function parseNetwork(text) {
    return String(text || '').split(/\r?\n/).slice(2).map(function (line) {
        var split = line.indexOf(':');
        if (split < 0) return null;
        var name = line.slice(0, split).trim();
        var counters = line.slice(split + 1).trim().split(/\s+/).map(Number);
        if (!name || counters.length < 9 || !finite(counters[0]) || !finite(counters[8])) return null;
        return { name: name.slice(0, 16), rxBytes: counters[0], txBytes: counters[8] };
    }).filter(Boolean).slice(0, 16);
}

function parseSwaps(text) {
    return String(text || '').split(/\r?\n/).slice(1).map(function (line) {
        var columns = line.trim().split(/\s+/);
        if (columns.length < 4 || !/^\//.test(columns[0])) return null;
        var sizeKB = Number(columns[2]);
        var usedKB = Number(columns[3]);
        if (!finite(sizeKB) || !finite(usedKB)) return null;
        return { name: columns[0].slice(0, 64), totalBytes: sizeKB * 1024, usedBytes: usedKB * 1024 };
    }).filter(Boolean).slice(0, 8);
}

function parseFrequency(text, path) {
    var khz = Number(String(text || '').trim());
    return finite(khz) && khz > 0 ? { frequencyMHz: khz / 1000, path: path } : null;
}

function parseProcessStat(text) {
    var match = /^(\d+) \((.*)\) (\S+) (.*)$/.exec(String(text || '').trim());
    if (!match) return null;
    var fields = match[4].trim().split(/\s+/);
    if (fields.length < 12) return null;
    var userTicks = Number(fields[10]);
    var systemTicks = Number(fields[11]);
    var startTicks = Number(fields[18]);
    if (!finite(userTicks) || !finite(systemTicks) || !finite(startTicks)) return null;
    return {
        name: match[2].replace(/[^A-Za-z0-9_. -]/g, '?').slice(0, 32),
        state: match[3],
        cpuTicks: userTicks + systemTicks,
        startTicks: startTicks
    };
}

function parseProcessRss(text) {
    var match = /^VmRSS:\s+(\d+)\s+kB$/m.exec(String(text || ''));
    return match ? Number(match[1]) * 1024 : null;
}

function readFrequency(fsModule) {
    var reading = parseFrequency(readText(fsModule, CPU_FREQ_PATH), CPU_FREQ_PATH);
    if (reading) return reading;
    return parseFrequency(readText(fsModule, CPU_FREQ_FALLBACK_PATH), CPU_FREQ_FALLBACK_PATH);
}

function readZram(fsModule) {
    if (typeof fsModule.readdirSync !== 'function') return null;
    var devices;
    try { devices = fsModule.readdirSync('/sys/block'); }
    catch (e) { return null; }
    var readings = [];
    devices.filter(function (name) { return /^zram\d+$/.test(name); }).slice(0, 8).forEach(function (name) {
        var values = String(readText(fsModule, '/sys/block/' + name + '/mm_stat') || '').trim().split(/\s+/).map(Number);
        if (values.length < 3 || !values.slice(0, 3).every(finite)) return;
        readings.push({ name: name, logicalBytes: values[0], compressedBytes: values[1], physicalBytes: values[2] });
    });
    return readings.length ? readings : null;
}

function readThermal(fsModule) {
    if (typeof fsModule.readdirSync !== 'function') return null;
    var zones = [];
    try { zones = fsModule.readdirSync(THERMAL_PATH); }
    catch (e) { zones = []; }
    var readings = [];
    zones.filter(function (name) { return /^thermal_zone\d+$/.test(name); }).slice(0, 8).forEach(function (name) {
        var base = THERMAL_PATH + '/' + name + '/';
        var type = readText(fsModule, base + 'type');
        var raw = Number(String(readText(fsModule, base + 'temp') || '').trim());
        if (!finite(raw)) return;
        var celsius = raw > 1000 ? raw / 1000 : raw;
        if (celsius < -20 || celsius > 200) return;
        readings.push({ name: String(type || name).trim().slice(0, 32), temperatureC: celsius });
    });
    if (readings.length) return readings;

    // Samsung SoCs may expose their sensor outside the standard thermal-zone class. Mirror Vetro's
    // fallback: find platform devices ending in "thermal" and read the first value in temperature.
    var devices = [];
    try { devices = fsModule.readdirSync(SOC_PATH); }
    catch (e) { return null; }
    devices.filter(function (name) { return THERMAL_DEVICE_RE.test(name); }).sort().forEach(function (name) {
        if (readings.length) return;
        var raw = Number(String(readText(fsModule, SOC_PATH + '/' + name + '/temperature') || '')
            .trim().split(/\s+/)[0]);
        if (!finite(raw)) return;
        var celsius = raw > 1000 ? raw / 1000 : raw;
        if (celsius >= -20 && celsius <= 200) readings.push({ name: 'SoC', temperatureC: celsius });
    });
    return readings.length ? readings : null;
}

function createReader(fsModule, storagePath) {
    fsModule = fsModule || fs;
    storagePath = storagePath || STORAGE_PATH;
    var previousProcessProbe = null;

    function readStorage(callback) {
        var done = false;
        function finish(stats) {
            if (done) return;
            done = true;
            callback(parseStatfs(stats, storagePath));
        }
        try {
            if (typeof fsModule.statfs === 'function') {
                fsModule.statfs(storagePath, function (error, stats) { finish(error ? null : stats); });
            } else if (typeof fsModule.statfsSync === 'function') {
                finish(fsModule.statfsSync(storagePath));
            } else {
                finish(null);
            }
        } catch (e) {
            finish(null);
        }
    }

    function readMemory() {
        return parseMeminfo(readText(fsModule, MEMORY_PATH));
    }

    function read(callback) {
        var memory = readMemory();
        var temperature = readThermal(fsModule);
        readStorage(function (storage) {
            callback({
                memory: result(memory, 'memory-unavailable'),
                storage: result(storage, 'storage-unavailable'),
                temperature: result(temperature, 'thermal-sensors-unavailable')
            });
        });
    }

    function details(callback) {
        read(function (basic) {
            var loadAverage = parseLoadAverage(readText(fsModule, LOAD_PATH));
            var uptimeSeconds = parseUptime(readText(fsModule, UPTIME_PATH));
            var cpuCores = parseCpuCores(readText(fsModule, STAT_PATH));
            var network = parseNetwork(readText(fsModule, NETWORK_PATH));
            var swaps = parseSwaps(readText(fsModule, SWAP_PATH));
            callback({
                memory: basic.memory,
                storage: basic.storage,
                swap: result(swaps, 'swap-unavailable'),
                zram: result(readZram(fsModule), 'zram-unavailable'),
                loadAverage: result(loadAverage, 'loadavg-unavailable'),
                uptimeSeconds: result(uptimeSeconds, 'uptime-unavailable'),
                cpuCores: result(cpuCores, 'per-core-counters-unavailable'),
                network: result(network, 'network-counters-unavailable'),
                cpuFrequency: result(readFrequency(fsModule), 'cpu-frequency-unavailable'),
                temperature: basic.temperature
            });
        });
    }

    function processProbe() {
        if (typeof fsModule.readdirSync !== 'function') return { ok: false, reason: 'proc-list-unavailable' };
        var names;
        try { names = fsModule.readdirSync('/proc'); }
        catch (e) { return { ok: false, reason: 'proc-list-unavailable' }; }
        var selfPid = typeof process !== 'undefined' && typeof process.pid === 'number' ? process.pid : null;
        var uid = null;
        try { if (typeof process.getuid === 'function') uid = process.getuid(); } catch (e) { uid = null; }
        var pids = names.filter(function (name) { return /^\d+$/.test(name) && Number(name) !== selfPid; })
            .sort(function (a, b) { return Number(b) - Number(a); });
        var checked = pids.slice(0, MAX_PROCESS_SCAN);
        var readableCpu = 0;
        var readableMemory = 0;
        var currentProcesses = {};
        var totalCpuTicks = parseAggregateCpu(readText(fsModule, STAT_PATH));
        var totalCpuDelta = previousProcessProbe && totalCpuTicks != null
            ? totalCpuTicks - previousProcessProbe.totalCpuTicks : null;
        checked.forEach(function (pid) {
            var stat = parseProcessStat(readText(fsModule, '/proc/' + pid + '/stat'));
            if (!stat) return;
            readableCpu++;
            var rssBytes = parseProcessRss(readText(fsModule, '/proc/' + pid + '/status'));
            if (rssBytes != null) readableMemory++;
            var previous = previousProcessProbe && previousProcessProbe.processes[pid];
            var delta = previous && stat.startTicks === previous.startTicks
                ? stat.cpuTicks - previous.cpuTicks : null;
            currentProcesses[pid] = {
                name: stat.name,
                cpuTicks: stat.cpuTicks,
                startTicks: stat.startTicks,
                rssBytes: rssBytes,
                cpuPercent: delta != null && delta >= 0 && totalCpuDelta > 0
                    ? Math.max(0, Math.min(100, delta * 100 / totalCpuDelta)) : null
            };
        });
        var readableProcesses = Object.keys(currentProcesses).map(function (pid) {
            var entry = currentProcesses[pid];
            return { pid: pid, name: entry.name, rssBytes: entry.rssBytes, cpuPercent: entry.cpuPercent };
        });
        var topByRss = readableProcesses.filter(function (entry) { return entry.rssBytes != null; })
            .sort(function (a, b) { return b.rssBytes - a.rssBytes; })
            .slice(0, 5).map(function (entry) {
                return { name: entry.name, rssBytes: entry.rssBytes, cpuPercent: entry.cpuPercent };
            });
        var topByCpu = readableProcesses.filter(function (entry) { return entry.cpuPercent != null; })
            .sort(function (a, b) { return b.cpuPercent - a.cpuPercent; })
            .slice(0, 5).map(function (entry) {
                return { name: entry.name, rssBytes: entry.rssBytes, cpuPercent: entry.cpuPercent };
            });
        previousProcessProbe = { totalCpuTicks: totalCpuTicks, processes: currentProcesses };
        var selfPath = selfPid == null ? null : '/proc/' + selfPid;
        var selfStat = selfPath ? parseProcessStat(readText(fsModule, selfPath + '/stat')) : null;
        var selfRss = selfPath ? parseProcessRss(readText(fsModule, selfPath + '/status')) : null;
        var memory = readMemory();
        return {
            ok: true,
            value: {
                serviceUid: uid,
                totalMemoryBytes: memory ? memory.totalBytes : null,
                selfCpuCountersReadable: !!selfStat,
                selfMemoryReadable: selfRss != null,
                otherProcessesVisible: pids.length,
                checkedOtherProcesses: checked.length,
                otherCpuCountersReadable: readableCpu,
                otherMemoryReadable: readableMemory,
                cpuIntervalAvailable: totalCpuDelta != null && totalCpuDelta > 0,
                scanLimited: pids.length > checked.length,
                topByRss: topByRss,
                topByCpu: topByCpu,
                appIdMapping: 'not checked; process names only'
            }
        };
    }

    return { read: read, details: details, processProbe: processProbe };
}

module.exports = {
    MEMORY_PATH: MEMORY_PATH,
    STORAGE_PATH: STORAGE_PATH,
    parseMeminfo: parseMeminfo,
    parseStatfs: parseStatfs,
    parseLoadAverage: parseLoadAverage,
    parseUptime: parseUptime,
    parseCpuCores: parseCpuCores,
    parseNetwork: parseNetwork,
    parseSwaps: parseSwaps,
    parseProcessStat: parseProcessStat,
    parseProcessRss: parseProcessRss,
    createReader: createReader
};
