import 'package:xml/xml.dart';

import '../domain/camera_provider.dart';

final _person = RegExp(
  r'^(?:person|people|human)(?:detected|detection|alarm|motion)?$',
);
final _vehicle = RegExp(
  r'^(?:vehicle|car)(?:detected|detection|alarm|motion)?$',
);
final _motion = RegExp(
  r'^(?:motion(?:alarm|detected|detection)?|cellmotiondetector|videomotion)$',
);
final _object = RegExp(
  r'^(?:objectdetection|objectclassification|objects?inside)$',
);
const _classKeys = {'class', 'objectclass', 'objecttype'};
const _stateKeys = {
  'state',
  'logicalstate',
  'active',
  'isactive',
  'alarm',
  'ismotion',
  'motion',
  'isperson',
  'ishuman',
  'isvehicle',
  'detected',
  'isdetected',
  'present',
  'ispresent',
  'isinside',
  'persondetected',
  'humandetected',
  'vehicledetected',
  'motiondetected',
};
const _inactive = {'false', '0', 'off', 'inactive', 'stop', 'stopped', 'end'};
const _ignoredOperations = {'initialized', 'deleted'};
final _keySeparators = RegExp(r'[^a-z0-9]');
final _topicWhitespace = RegExp(r'\s+');

String _key(String value) => value.toLowerCase().replaceAll(_keySeparators, '');
XmlElement? _child(XmlElement? node, String name) =>
    node?.childElements.where((e) => e.name.local == name).firstOrNull;

/// Reads each ONVIF message independently, including its own timestamp.
List<CameraDetection> parseOnvifEvents(String xml, {DateTime? now}) {
  final XmlDocument document;
  try {
    document = XmlDocument.parse(xml);
  } on XmlException {
    return const [];
  }
  final fallback = (now ?? DateTime.now()).toUtc();
  final result = <CameraDetection>[];
  for (final notification in document.descendants.whereType<XmlElement>()) {
    if (notification.name.local != 'NotificationMessage') continue;
    final topic = _child(notification, 'Topic')?.innerText;
    final message = _child(_child(notification, 'Message'), 'Message');
    if (topic == null || message == null) continue;
    final operation = message
        .getAttribute('PropertyOperation')
        ?.trim()
        .toLowerCase();
    if (_ignoredOperations.contains(operation)) continue;
    final data = _child(message, 'Data');
    final items =
        data?.childElements.where((e) => e.name.local == 'SimpleItem') ??
        const <XmlElement>[];
    String itemKey(XmlElement e) => _key(e.getAttribute('Name') ?? '');
    String itemValue(XmlElement e) =>
        e.getAttribute('Value')?.trim().toLowerCase() ?? '';
    if (items.any(
      (item) =>
          _stateKeys.contains(itemKey(item)) &&
          _inactive.contains(itemValue(item)),
    )) {
      continue;
    }

    final eventTopic = _key(
      topic
          .trim()
          .split(_topicWhitespace)
          .first
          .split('/')
          .last
          .split(':')
          .last,
    );
    final declared = items
        .where((item) => _classKeys.contains(itemKey(item)))
        .map((item) => _key(itemValue(item)));
    String? type;
    if (_person.hasMatch(eventTopic)) {
      type = 'person';
    } else if (_vehicle.hasMatch(eventTopic)) {
      type = 'vehicle';
    } else if (_motion.hasMatch(eventTopic)) {
      type = 'motion';
    } else if (_object.hasMatch(eventTopic)) {
      if (declared.any(_person.hasMatch)) {
        type = 'person';
      } else if (declared.any(_vehicle.hasMatch)) {
        type = 'vehicle';
      }
    }
    if (type == null) continue;
    final time = DateTime.tryParse(
      message.getAttribute('UtcTime')?.trim() ?? '',
    );
    result.add(
      CameraDetection(
        type: type,
        occurredAt: time?.toUtc() ?? fallback,
        source: 'onvif',
      ),
    );
  }
  return result;
}
