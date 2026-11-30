'use strict';

const person = /^(?:person|people|human)(?:detected|detection|alarm|motion)?$/;
const vehicle = /^(?:vehicle|car)(?:detected|detection|alarm|motion)?$/;
const motion = /^(?:motion(?:alarm|detected|detection)?|cellmotiondetector|videomotion)$/;
const object = /^(?:objectdetection|objectclassification|objects?inside)$/;
const classKeys = new Set(['class', 'objectclass', 'objecttype']);
const stateKeys = new Set([
  'state', 'logicalstate', 'active', 'isactive', 'alarm', 'ismotion', 'motion',
  'isperson', 'ishuman', 'isvehicle', 'detected', 'isdetected', 'present', 'ispresent', 'isinside',
  'persondetected', 'humandetected', 'vehicledetected', 'motiondetected',
]);
const inactive = new Set(['false', '0', 'off', 'inactive', 'stop', 'stopped', 'end']);
const ignoredOperations = new Set(['initialized', 'deleted']);

const key = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const attributes = (text) => new Map(
  [...text.matchAll(/(?:^|\s)([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
    .map(([, name, double, single]) => [name.toLowerCase(), (double ?? single).trim()]),
);

/** Extracts event facts, never text from the enclosing SOAP reply or Source. */
function parseOnvifEvents(xml, now = new Date()) {
  const clean = xml.replace(/<!--[\s\S]*?-->/g, '');
  const notifications = /<(?:[\w.-]+:)?NotificationMessage(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?NotificationMessage\s*>/g;
  const events = [];
  for (const [, body] of clean.matchAll(notifications)) {
    const topic = /<(?:[\w.-]+:)?Topic(?:\s[^>]*)?>\s*([^<]+?)\s*<\/(?:[\w.-]+:)?Topic\s*>/.exec(body)?.[1];
    if (!topic) continue;
    // The WS-Notification Message wraps the ONVIF Message payload.
    const message = /<(?:[\w.-]+:)?Message\b[^>]*>\s*<(?:[\w.-]+:)?Message\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?Message\s*>/.exec(body);
    if (!message) continue;
    const [, header, payload] = message;
    const metadata = attributes(header);
    if (ignoredOperations.has(metadata.get('propertyoperation')?.toLowerCase())) continue;
    const data = /<(?:[\w.-]+:)?Data(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?Data\s*>/.exec(payload)?.[1] ?? '';
    const items = [...data.matchAll(/<(?:[\w.-]+:)?SimpleItem\b([^>]*)>/g)]
      .map(([, item]) => attributes(item));
    if (items.some((item) => stateKeys.has(key(item.get('name') ?? '')) &&
        inactive.has(item.get('value')?.toLowerCase()))) continue;

    const eventTopic = key(topic.trim().split(/\s+/)[0].split('/').at(-1).split(':').at(-1));
    const declared = items
      .filter((item) => classKeys.has(key(item.get('name') ?? '')))
      .map((item) => key(item.get('value') ?? ''));
    const matches = (pattern, values) => values.some((value) => pattern.test(value));
    let type = null;
    if (person.test(eventTopic)) type = 'person';
    else if (vehicle.test(eventTopic)) type = 'vehicle';
    else if (motion.test(eventTopic)) type = 'motion';
    else if (object.test(eventTopic)) {
      if (matches(person, declared)) type = 'person';
      else if (matches(vehicle, declared)) type = 'vehicle';
    }
    if (!type) continue;
    const when = Date.parse(metadata.get('utctime') ?? '');
    events.push({type, source: 'onvif',
      occurredAt: Number.isFinite(when) ? new Date(when).toISOString() : now.toISOString()});
  }
  return events;
}

function isOnvifPullReply(xml) {
  // A quiet camera may return an empty PullMessagesResponse. A SOAP Fault or
  // a generic HTTP 200 page cannot confirm that the subscription works.
  const clean = xml.replace(/<!--[\s\S]*?-->/g, '');
  const body = /<(?:[\w.-]+:)?Body\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?Body\s*>/.exec(clean)?.[1]?.trim();
  if (!body) return false;
  return /^<(?:[\w.-]+:)?PullMessagesResponse(?:\s[^<>]*)?\/>$/.test(body) ||
    /^<((?:[\w.-]+:)?PullMessagesResponse)(?:\s[^<>]*)?>[\s\S]*<\/\1\s*>$/.test(body);
}

module.exports = {parseOnvifEvents, isOnvifPullReply};
