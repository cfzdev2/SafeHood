'use strict';

const {deepEqual} = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const {parseOnvifEvents} = require('../onvif_event_parser');

test('ONVIF separates alarms in one pull and ignores false or initial states', () => {
  const xml = readFileSync(join(__dirname, '../../test/fixtures/onvif_alarm_batch.xml'), 'utf8');
  deepEqual(parseOnvifEvents(xml).map(({type, occurredAt}) => [type, occurredAt]), [
    ['motion', '2026-11-30T10:00:01.000Z'],
    ['person', '2026-11-30T10:00:03.000Z'],
    ['vehicle', '2026-11-30T10:00:04.000Z'],
  ]);
});
