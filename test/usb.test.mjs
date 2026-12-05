import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../src/js/usb.js', import.meta.url), 'utf8');

function usbApi() {
    const sandbox = { window: {} };
    vm.runInNewContext(source, sandbox, { filename: 'usb.js' });
    return sandbox.window.USB;
}

const internal = { type: 'INTERNAL', capacity: 4125884416, isRemovable: false };
const stick = { type: 'USB_DEVICE', capacity: 15646851072, isRemovable: true };

test('only removable units count as USB drives', () => {
    const usb = usbApi();
    assert.equal(usb.removableUnits({ units: [internal] }).length, 0);
    assert.equal(usb.removableUnits({ units: [internal, stick] }).length, 1);
    assert.equal(usb.removableUnits({ units: [internal, stick, stick] }).length, 2);
    assert.equal(usb.removableUnits(null).length, 0);
});

test('mount paths come from the filesystem URI or the drive label', () => {
    const usb = usbApi();
    assert.equal(usb.toPath('file:///opt/media/USBDriveA1'), '/opt/media/USBDriveA1');
    assert.equal(usb.toPath('removable_sda1'), null);
    assert.equal(usb.fallbackPath('removable_sda1'), '/opt/media/USBDriveA1');
    assert.equal(usb.fallbackPath('removable_sdb2'), '/opt/media/USBDriveB2');
});

test('a drive label names its block device', () => {
    const usb = usbApi();
    assert.equal(usb.blockOf('removable_sda1'), 'sda');
    assert.equal(usb.blockOf('removable_sdb2'), 'sdb');
    assert.equal(usb.blockOf('internal0'), null);
});

test('a physical port is its USB bus number and port path', () => {
    const usb = usbApi();
    assert.equal(usb.portKey('2', '1'), '2-1');
    assert.equal(usb.portKey('5\n', '1.3\n'), '5-1.3');
    assert.equal(usb.portKey(null, '1'), null);
});

test('sizes are shown in GB', () => {
    const usb = usbApi();
    assert.equal(usb.formatSize(15646851072), '15 GB');
    assert.equal(usb.formatSize(2147483648), '2 GB');
    assert.equal(usb.formatSize(0), '');
});
