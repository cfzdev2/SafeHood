'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');
const {selectDevice} = require('../start_dev_android.cjs');

const devices = 'List of devices attached\r\n' +
  'USB123\tdevice\r\nemulator-5554\tdevice\r\nUSB456\tunauthorized\r\n';

test('prefers the USB phone when the Android emulator is also open', () => {
  assert.equal(selectDevice(devices), 'USB123');
  assert.equal(selectDevice(devices, 'emulator-5554'), 'emulator-5554');
  assert.throws(() => selectDevice(devices, 'USB456'), /nie widzi gotowego/);
});

test('rejects ambiguous targets rather than redirecting the wrong phone', () => {
  assert.throws(() => selectDevice(devices + 'USB999\tdevice\n'), /Wybierz urządzenie/);
  assert.throws(() => selectDevice('USB456\tunauthorized'), /nie widzi gotowego/);
});
