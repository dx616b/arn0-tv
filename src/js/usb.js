/*
 * USB drives for Home. tizen.systeminfo STORAGE lists removable units and fires on every free-space
 * change, so we only react when the set of removable units changes. For each drive we then read
 * /sys (readable from a web app on Tizen TVs) to learn which physical port it is in, so a shortcut
 * can follow a port instead of a drive letter. Drives themselves come from tizen.filesystem
 * (label removable_sdXN, mounted at /opt/media/USBDriveXN).
 * Opening mirrors what Samsung's usb-launcher-service sends to MyContents when a drive mounts.
 */
(function () {
    'use strict';

    var MYCONTENTS = 'com.samsung.tv.mycontents';
    var USB_DEVICES = '/sys/bus/usb/devices';

    var drives = [];
    var lastSig = null;
    var listeners = [];
    var started = false;
    var retries = 0;

    function removableUnits(value) {
        var units = (value && value.units) || [];
        return units.filter(function (u) { return u.isRemovable && u.type !== 'INTERNAL'; });
    }

    function signature(units) {
        return units.map(function (u) { return u.type + ':' + u.capacity; }).join(',');
    }

    function formatSize(bytes) {
        if (typeof bytes !== 'number' || !isFinite(bytes) || bytes <= 0) return '';
        var gb = bytes / (1024 * 1024 * 1024);
        return (gb >= 10 ? Math.round(gb) : Math.round(gb * 10) / 10) + ' GB';
    }

    function toPath(uri) {
        var path = String(uri || '').replace(/^file:\/\//, '');
        return path.indexOf('/opt/') === 0 ? path : null;
    }

    // "removable_sda1" -> "/opt/media/USBDriveA1"
    function fallbackPath(label) {
        var m = /^removable_sd([a-z])(\d+)$/.exec(label || '');
        return m ? '/opt/media/USBDrive' + m[1].toUpperCase() + m[2] : '/opt/media/USBDriveA1';
    }

    // "removable_sda1" -> "sda"
    function blockOf(label) {
        var m = /^removable_(sd[a-z]+)\d+$/.exec(label || '');
        return m ? m[1] : null;
    }

    // Physical port id: USB bus number + port path, e.g. "2-1" (a drive behind a hub: "2-1.3").
    function portKey(busnum, devpath) {
        return busnum && devpath ? String(busnum).trim() + '-' + String(devpath).trim() : null;
    }

    function sysResolve(path, ok, fail) {
        try {
            tizen.filesystem.resolve('file://' + path, ok, fail, 'r');
        } catch (e) {
            fail(e);
        }
    }

    function sysRead(path, cb) {
        sysResolve(path, function (file) {
            file.readAsText(function (text) { cb(String(text).trim()); }, function () { cb(null); });
        }, function () { cb(null); });
    }

    function sysList(path, cb) {
        sysResolve(path, function (dir) {
            if (!dir.isDirectory) return cb(null);
            dir.listFiles(function (list) {
                cb(list.map(function (f) { return f.name; }));
            }, function () { cb(null); });
        }, function () { cb(null); });
    }

    // Looks below a USB interface for the block device (sda ...) it carries, up to `depth` levels.
    function findBlocks(path, depth, cb) {
        if (depth < 0) return cb([]);
        sysList(path, function (names) {
            if (!names) return cb([]);
            if (names.indexOf('block') >= 0) {
                sysList(path + '/block', function (blocks) { cb(blocks || []); });
                return;
            }
            var found = [];
            var pending = 0;
            names.filter(function (n) { return /^(host|target|\d+:)/.test(n); }).forEach(function (n) {
                pending++;
                findBlocks(path + '/' + n, depth - 1, function (blocks) {
                    found = found.concat(blocks);
                    if (--pending === 0) cb(found);
                });
            });
            if (!pending) cb(found);
        });
    }

    // { sda: { port, name, serial }, ... } for every USB mass-storage device; {} if /sys is blocked.
    function scanPorts(cb) {
        var byBlock = {};
        sysList(USB_DEVICES, function (names) {
            var devices = (names || []).filter(function (n) { return /^\d+-\d+(\.\d+)*$/.test(n); });
            var pending = devices.length;
            if (!pending) return cb(byBlock);
            devices.forEach(function (dev) {
                var base = USB_DEVICES + '/' + dev;
                var info = {};
                var fields = ['busnum', 'devpath', 'manufacturer', 'product', 'serial'];
                var left = fields.length + 1;
                function finish() {
                    if (--left) return;
                    var port = portKey(info.busnum, info.devpath);
                    Object.keys(info.blocks || {}).forEach(function (block) {
                        byBlock[block] = {
                            port: port,
                            name: info.product || info.manufacturer || '',
                            serial: info.serial || ''
                        };
                    });
                    if (--pending === 0) cb(byBlock);
                }
                fields.forEach(function (f) {
                    sysRead(base + '/' + f, function (v) { info[f] = v; finish(); });
                });
                sysList(base, function (children) {
                    var ifaces = (children || []).filter(function (n) { return n.indexOf(dev + ':') === 0; });
                    var open = ifaces.length;
                    info.blocks = {};
                    if (!open) return finish();
                    ifaces.forEach(function (iface) {
                        findBlocks(base + '/' + iface, 5, function (blocks) {
                            blocks.forEach(function (b) { info.blocks[b] = true; });
                            if (--open === 0) finish();
                        });
                    });
                });
            });
        });
    }

    function readSize(block, cb) {
        sysRead('/sys/block/' + block + '/size', function (text) {
            var sectors = parseInt(text, 10);
            cb(isFinite(sectors) ? sectors * 512 : 0);
        });
    }

    function resolveDrive(storage, ports, cb) {
        var done = false;
        var block = blockOf(storage.label);
        var info = (block && ports[block]) || {};
        function finish(path, bytes) {
            if (done) return;
            done = true;
            cb({
                id: storage.label,
                path: path || fallbackPath(storage.label),
                size: formatSize(bytes),
                port: info.port || null,
                name: info.name || '',
                serial: info.serial || ''
            });
        }
        function withSize(path) {
            if (!block) return finish(path, 0);
            readSize(block, function (bytes) { finish(path, bytes); });
        }
        try {
            tizen.filesystem.resolve(storage.label, function (dir) {
                withSize(toPath(dir.toURI()));
            }, function () { withSize(null); }, 'r');
        } catch (e) {
            withSize(null);
        }
        setTimeout(function () { finish(null, 0); }, 3000);
    }

    function notify() {
        listeners.forEach(function (fn) { fn(drives); });
    }

    function setDrives(list) {
        drives = list;
        if (window.DevLog) DevLog.log('USB drives: ' + (list.length ? list.map(function (d) {
            return (d.port || '?') + ' ' + d.path + (d.size ? ' ' + d.size : '') + (d.name ? ' ' + d.name : '');
        }).join(', ') : 'none'));
        notify();
    }

    // A new drive is announced before it has finished mounting, so a list that comes up short is
    // read again shortly after.
    function retryIfShort(value, units, found) {
        if (found.length >= units.length || retries >= 6) return;
        retries++;
        setTimeout(function () {
            lastSig = null;
            sync(value, true);
        }, 1500);
    }

    function sync(value, isRetry) {
        var units = removableUnits(value);
        var sig = signature(units);
        if (sig === lastSig) return;
        lastSig = sig;
        if (!isRetry) retries = 0;
        if (!units.length) {
            setDrives([]);
            return;
        }
        try {
            tizen.filesystem.listStorages(function (list) {
                if (sig !== lastSig) return;
                var external = list.filter(function (s) { return s.type === 'EXTERNAL' && s.state === 'MOUNTED'; });
                if (!external.length) {
                    setDrives([]);
                    retryIfShort(value, units, []);
                    return;
                }
                scanPorts(function (ports) {
                    if (sig !== lastSig) return;
                    var found = [];
                    external.forEach(function (storage) {
                        resolveDrive(storage, ports, function (drive) {
                            found.push(drive);
                            if (found.length < external.length || sig !== lastSig) return;
                            found.sort(function (a, b) { return a.path < b.path ? -1 : 1; });
                            if (Object.keys(ports).length) {
                                // A drive still listed but gone from /sys is being unplugged.
                                found = found.filter(function (d) { return d.port; });
                            } else {
                                // /sys unreadable on this TV: fall back to detection order as the port.
                                found.forEach(function (d, i) { d.port = 'n' + (i + 1); });
                            }
                            setDrives(found);
                            retryIfShort(value, units, found);
                        });
                    });
                });
            }, function () { setDrives([]); });
        } catch (e) {
            if (window.DevLog) DevLog.log('USB: could not list drives: ' + DevLog.errorText(e));
        }
    }

    function start() {
        if (started || !window.tizen || !tizen.systeminfo) return;
        started = true;
        try {
            tizen.systeminfo.getPropertyValue('STORAGE', sync, function () {});
            tizen.systeminfo.addPropertyValueChangeListener('STORAGE', sync);
        } catch (e) {
            if (window.DevLog) DevLog.log('USB detection unavailable: ' + DevLog.errorText(e));
        }
    }

    function open(drive) {
        if (!drive) return Promise.reject(new Error('No USB drive'));
        var name = drive.name || 'USB drive';
        var fields = {
            called_app: 'org.tizen.usb-launcher-tv',
            device_path: drive.path,
            device_name: name,
            device_type: 'USB',
            device_busnumber: '-1',
            device_addressnumber: '-1',
            vendor_name: name,
            content_type: 'all'
        };
        var data = Object.keys(fields).map(function (key) {
            return new tizen.ApplicationControlData(key, [fields[key]]);
        });
        var control = new tizen.ApplicationControl(
            'http://tizen.org/appcontrol/operation/default', null, null, null, data);
        return Apps.launchAppControl(MYCONTENTS, control);
    }

    window.USB = {
        start: start,
        open: open,
        drives: function () { return drives.slice(); },
        // The drive currently in physical port `port` (e.g. "2-1"), or null.
        drive: function (port) {
            for (var i = 0; i < drives.length; i++) {
                if (drives[i].port === port) return drives[i];
            }
            return null;
        },
        onChange: function (fn) { listeners.push(fn); },
        removableUnits: removableUnits,
        formatSize: formatSize,
        toPath: toPath,
        fallbackPath: fallbackPath,
        blockOf: blockOf,
        portKey: portKey
    };
})();
