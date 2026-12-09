'use strict';

// Read-only, on-demand sampling. The aggregate /proc/stat line already includes every core.
// This measures the TV, not the launcher process, and never needs Vetro or root privileges.
var fs = require('fs');

function parseStat(text) {
    var aggregate = /^cpu\s+([^\n]+)/m.exec(String(text || ''));
    var cores = String(text || '').match(/^cpu\d+\s/gm) || [];
    if (!aggregate || !cores.length) return null;
    var fields = aggregate[1].trim().split(/\s+/).map(Number);
    if (fields.length < 4 || fields.some(function (value) {
        return !isFinite(value) || value < 0 || Math.floor(value) !== value;
    })) return null;
    // guest and guest_nice are already included in user/nice; don't count them twice.
    var total = fields.slice(0, 8).reduce(function (sum, value) { return sum + value; }, 0);
    // I/O wait isn't CPU execution time, so include it with idle.
    var idle = fields[3] + (fields[4] || 0);
    if (total <= 0 || idle > total) return null;
    return { total: total, idle: idle, coreCount: cores.length };
}

function createSampler(read, clock) {
    read = read || function () { return fs.readFileSync('/proc/stat', 'utf8'); };
    clock = clock || Date.now;
    var previous = null;
    var previousAt = 0;
    var cached = null;

    return function () {
        var now = clock();
        if (previous && now >= previousAt && now - previousAt < 250) {
            return cached || { ok: false, reason: 'warming-up' };
        }
        var current;
        try { current = parseStat(read()); }
        catch (e) { current = null; }
        if (!current) {
            previous = null;
            cached = null;
            return { ok: false, reason: 'cpu-unavailable' };
        }
        var old = previous;
        var elapsed = now - previousAt;
        previous = current;
        previousAt = now;
        if (!old || current.coreCount !== old.coreCount || elapsed < 250 ||
                current.total < old.total || current.idle < old.idle) {
            cached = null;
            return { ok: false, reason: 'warming-up' };
        }
        var total = current.total - old.total;
        var idle = current.idle - old.idle;
        if (total <= 0 || idle > total) {
            cached = null;
            return { ok: false, reason: 'warming-up' };
        }
        cached = { ok: true, load: (total - idle) / total, coreCount: current.coreCount,
            windowMs: elapsed, source: 'all-cores' };
        return cached;
    };
}

module.exports = { parseStat: parseStat, createSampler: createSampler };
