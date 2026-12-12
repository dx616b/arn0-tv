import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const {
    parseMeminfo, parseStatfs, parseLoadAverage, parseUptime, parseCpuCores, parseNetwork, parseSwaps,
    parseProcessStat, parseProcessRss, createReader
} = require('../src/service/system-stats.js');

const MEMINFO = [
    'MemTotal:        1876132 kB',
    'MemFree:          361204 kB',
    'MemAvailable:     835664 kB',
    'Buffers:          110580 kB',
    'Cached:           415400 kB',
    'SwapTotal:       1125440 kB',
    'SwapFree:         533740 kB'
].join('\n');

test('companion parses procfs memory counters into validated byte readings', () => {
    const memory = parseMeminfo(MEMINFO);
    assert.equal(memory.totalBytes, 1876132 * 1024);
    assert.equal(memory.availableBytes, 835664 * 1024);
    assert.equal(memory.status, 'NORMAL');
    assert.equal(memory.swapTotalBytes, 1125440 * 1024);
    assert.equal(memory.swapFreeBytes, 533740 * 1024);
});

test('memory parser falls back to free, buffers and cache when MemAvailable is absent', () => {
    const memory = parseMeminfo('MemTotal: 1000 kB\nMemFree: 100 kB\nBuffers: 50 kB\nCached: 150 kB');
    assert.equal(memory.availableBytes, 300 * 1024);
});

test('memory parser rejects missing, malformed or impossible counters', () => {
    assert.equal(parseMeminfo('not proc data'), null);
    assert.equal(parseMeminfo('MemTotal: 0 kB\nMemAvailable: 0 kB'), null);
    assert.equal(parseMeminfo('MemTotal: 100 kB\nMemAvailable: 900 kB').availableBytes, 100 * 1024);
});

test('statfs readings use available blocks and produce validated storage totals', () => {
    assert.deepEqual(parseStatfs({ bsize: 4096, blocks: 100, bfree: 35, bavail: 25 }, '/opt'), {
        totalBytes: 409600,
        availableBytes: 102400,
        usedBytes: 307200,
        usedPercent: 75,
        mount: '/opt'
    });
    assert.equal(parseStatfs({ bsize: 0, blocks: 100, bavail: 20 }, '/opt'), null);
});

test('companion reader independently reports procfs and statfs availability', async () => {
    const fakeFs = {
        readFileSync(path) {
            assert.equal(path, '/proc/meminfo');
            return MEMINFO;
        },
        statfs(path, callback) {
            assert.equal(path, '/opt');
            callback(null, { bsize: 4096, blocks: 100, bavail: 25 });
        }
    };
    const result = await new Promise(resolve => createReader(fakeFs).read(resolve));
    assert.equal(result.memory.ok, true);
    assert.equal(result.memory.value.totalBytes, 1876132 * 1024);
    assert.equal(result.storage.ok, true);
    assert.equal(result.storage.value.availableBytes, 25 * 4096);
    assert.deepEqual(result.temperature, { ok: false, reason: 'thermal-sensors-unavailable' });
});

test('companion reader reports unavailable storage when statfs is unsupported', async () => {
    const fakeFs = { readFileSync: () => MEMINFO };
    const result = await new Promise(resolve => createReader(fakeFs).read(resolve));
    assert.equal(result.memory.ok, true);
    assert.deepEqual(result.storage, { ok: false, reason: 'storage-unavailable' });
});

test('procfs parsers validate load, uptime, per-core counters, network totals and swap devices', () => {
    assert.deepEqual(parseLoadAverage('1.25 2.50 3.75 4/123 456'), [1.25, 2.5, 3.75]);
    assert.equal(parseUptime('49225.74 167369.04'), 49225.74);
    assert.deepEqual(parseCpuCores('cpu 1 2 3 4\ncpu0 10 2 3 40 5 6 7 8\ncpu1 11 2 3 41 5 6 7 8'), [
        { name: 'cpu0', counters: [10, 2, 3, 40, 5, 6, 7, 8] },
        { name: 'cpu1', counters: [11, 2, 3, 41, 5, 6, 7, 8] }
    ]);
    assert.deepEqual(parseNetwork('header\nheader\n eth0: 100 2 0 0 0 0 0 0 50 1 0 0 0 0 0 0'), [
        { name: 'eth0', rxBytes: 100, txBytes: 50 }
    ]);
    assert.deepEqual(parseSwaps('Filename Type Size Used Priority\n/dev/zram0 partition 1125440 634976 -2'), [
        { name: '/dev/zram0', totalBytes: 1125440 * 1024, usedBytes: 634976 * 1024 }
    ]);
});

test('process parsers extract only the name, CPU ticks and resident memory', () => {
    const fields = Array.from({ length: 21 }, () => '0');
    fields[10] = '120';
    fields[11] = '30';
    assert.deepEqual(JSON.parse(JSON.stringify(parseProcessStat('123 (TV App) S ' + fields.join(' ')))), {
        name: 'TV App', state: 'S', cpuTicks: 150, startTicks: 0
    });
    assert.equal(parseProcessRss('Name:\tTV App\nVmRSS:\t2048 kB\n'), 2048 * 1024);
    assert.equal(parseProcessRss('Name:\tTV App'), null);
});

test('process probe checks cross-process stat/status access and computes CPU share on a second sample', () => {
    const currentPid = String(process.pid);
    let aggregateUser = 100;
    let aggregateIdle = 900;
    let smallAppTicks = 13;
    function stat(pid, name, ticks) {
        const fields = Array.from({ length: 21 }, () => '0');
        fields[10] = String(ticks);
        fields[18] = '1';
        return pid + ' (' + name + ') S ' + fields.join(' ');
    }
    const fakeFs = {
        readdirSync(path) {
            assert.equal(path, '/proc');
            return [currentPid, '501', '502', 'self', 'net'];
        },
        readFileSync(path) {
            if (path === '/proc/stat') return 'cpu ' + aggregateUser + ' 0 0 ' + aggregateIdle + ' 0 0 0 0';
            if (path === '/proc/' + currentPid + '/stat') return stat(currentPid, 'arn0-service', 30);
            if (path === '/proc/' + currentPid + '/status') return 'Name:\tarn0-service\nVmRSS:\t1000 kB\n';
            if (path === '/proc/502/stat') return stat('502', 'small-app', smallAppTicks);
            if (path === '/proc/502/status') return 'Name:\tsmall-app\nVmRSS:\t500 kB\n';
            if (path === '/proc/501/stat') return stat('501', 'large-app', 50);
            throw new Error('EACCES');
        }
    };
    const reader = createReader(fakeFs);
    const first = reader.processProbe();
    assert.equal(first.ok, true);
    assert.equal(first.value.serviceUid, process.getuid());
    assert.equal(first.value.selfCpuCountersReadable, true);
    assert.equal(first.value.selfMemoryReadable, true);
    assert.equal(first.value.otherProcessesVisible, 2);
    assert.equal(first.value.otherCpuCountersReadable, 2);
    assert.equal(first.value.otherMemoryReadable, 1);
    assert.equal(first.value.cpuIntervalAvailable, false);
    assert.equal(first.value.topByRss[0].cpuPercent, null);

    aggregateUser += 100;
    aggregateIdle += 100;
    smallAppTicks += 20;
    const second = reader.processProbe();
    assert.equal(second.value.cpuIntervalAvailable, true);
    assert.equal(second.value.topByRss[0].cpuPercent, 10);
    assert.equal(second.value.topByCpu[0].name, 'small-app');
    assert.equal(second.value.topByCpu[0].cpuPercent, 10);
    assert.equal(JSON.stringify(second).includes('cmdline'), false);
});

test('temperature reader falls back to Samsung SoC thermal sysfs format', async () => {
    const fakeFs = {
        readFileSync(path) {
            if (path === '/proc/meminfo') return MEMINFO;
            if (path === '/sys/devices/platform/soc/thermal/temperature') return '64 64 61 62 63 58';
            throw new Error('ENOENT');
        },
        statfs(path, callback) { callback(null, { bsize: 4096, blocks: 100, bavail: 25 }); },
        readdirSync(path) {
            if (path === '/sys/class/thermal') return [];
            if (path === '/sys/block') return [];
            if (path === '/sys/devices/platform/soc') return ['thermal'];
            throw new Error('ENOENT');
        }
    };
    const stats = await new Promise(resolve => createReader(fakeFs).details(resolve));
    assert.deepEqual(stats.temperature, { ok: true, value: [{ name: 'SoC', temperatureC: 64 }] });
});

test('local system readings collect available procfs and sysfs sources independently', async () => {
    const files = {
        '/proc/meminfo': MEMINFO,
        '/proc/loadavg': '1.2 2.3 3.4 5/2347 2267',
        '/proc/uptime': '49225.74 167369.04',
        '/proc/stat': 'cpu 1 2 3 4\ncpu0 10 2 3 40 5 6 7 8\ncpu1 11 2 3 41 5 6 7 8',
        '/proc/net/dev': 'header\nheader\n eth0: 100 2 0 0 0 0 0 0 50 1 0 0 0 0 0 0',
        '/proc/swaps': 'Filename Type Size Used Priority\n/dev/zram0 partition 1000 200 -2',
        '/sys/block/zram0/mm_stat': '512000 250000 128000 0 0 0 0 0',
        '/sys/devices/system/cpu/cpufreq/policy0/scaling_cur_freq': '1600000',
        '/sys/class/thermal/thermal_zone0/type': 'soc',
        '/sys/class/thermal/thermal_zone0/temp': '67500'
    };
    const fakeFs = {
        readFileSync(path) {
            if (!(path in files)) throw new Error('ENOENT');
            return files[path];
        },
        statfs(path, callback) { callback(null, { bsize: 4096, blocks: 100, bavail: 25 }); },
        readdirSync(path) {
            if (path === '/sys/class/thermal') return ['thermal_zone0'];
            if (path === '/sys/block') return ['zram0'];
            throw new Error('ENOENT');
        }
    };
    const probe = await new Promise(resolve => createReader(fakeFs).details(resolve));
    assert.equal(probe.memory.ok, true);
    assert.equal(probe.storage.ok, true);
    assert.equal(probe.swap.value[0].name, '/dev/zram0');
    assert.deepEqual(probe.zram.value[0], {
        name: 'zram0', logicalBytes: 512000, compressedBytes: 250000, physicalBytes: 128000
    });
    assert.deepEqual(probe.loadAverage.value, [1.2, 2.3, 3.4]);
    assert.equal(probe.uptimeSeconds.value, 49225.74);
    assert.deepEqual(probe.cpuCores.value.map(core => core.name), ['cpu0', 'cpu1']);
    assert.deepEqual(probe.network.value[0], { name: 'eth0', rxBytes: 100, txBytes: 50 });
    assert.equal(probe.cpuFrequency.value.frequencyMHz, 1600);
    assert.deepEqual(probe.temperature.value, [{ name: 'soc', temperatureC: 67.5 }]);
});
