import 'dart:async';
import 'package:flutter/material.dart';

import '../core/services/push_tap_inbox.dart';

class PushTapRoutes {
  Route<void>? _route;
  PushTarget? _target;

  void show(
    NavigatorState navigator,
    PushTarget target,
    WidgetBuilder builder,
  ) {
    final replacing = _route?.isCurrent == true;
    if (replacing &&
        _target?.id == target.id &&
        _target?.destination == target.destination) {
      return;
    }
    final route = MaterialPageRoute<void>(builder: builder);
    _route = route;
    _target = target;
    final popped = replacing
        ? navigator.pushReplacement<void, void>(route)
        : navigator.push<void>(route);
    unawaited(
      popped.then((_) {
        if (identical(_route, route)) {
          _route = null;
          _target = null;
        }
      }),
    );
  }
}
