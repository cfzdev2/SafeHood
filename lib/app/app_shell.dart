import 'dart:async';

import 'push_tap_routes.dart';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../core/services/push_notification_service.dart';
import '../core/state/app_state.dart';
import '../core/services/push_tap_inbox.dart';
import '../features/incidents/presentation/incident_alert_screen.dart';
import '../features/cameras/data/camera_service.dart';
import '../features/cameras/data/camera_monitoring_coordinator.dart';
import '../features/cameras/domain/camera.dart';
import '../features/bridges/data/bridge_service.dart';
import '../features/bridges/domain/bridge_status.dart';
import '../features/cameras/presentation/cameras_screen.dart';
import '../features/camera_events/data/camera_monitoring_service.dart';
import '../features/community/presentation/community_screen.dart';
import '../features/incidents/data/incident_service.dart';
import '../features/incidents/domain/incident.dart';
import '../features/incidents/presentation/incidents_screen.dart';
import '../features/profile/domain/app_user.dart';
import '../features/profile/presentation/profile_screen.dart';
import '../features/camera_events/presentation/camera_event_details_screen.dart';

class AppShell extends StatefulWidget {
  final AppUser currentUser;

  const AppShell({super.key, required this.currentUser});

  @override
  State<AppShell> createState() => _AppShellState();
}

class _AppShellState extends State<AppShell> with WidgetsBindingObserver {
  int selectedIndex = 0;

  late final AppState appState;

  final PushNotificationService _pushNotificationService =
      PushNotificationService.instance;

  final IncidentService _incidentService = IncidentService();

  final CameraService _cameraService = CameraService();

  final CameraMonitoringService _cameraMonitoringService =
      CameraMonitoringService();

  late final Stream<List<Incident>> _incidentsStream;

  StreamSubscription<List<Camera>>? _camerasSubscription;
  StreamSubscription<List<BridgeStatus>>? _bridgesSubscription;
  final _automaticMonitoring = CameraMonitoringCoordinator.instance;
  late final int _monitoringGeneration;

  Timer? _incidentStatusTimer;

  final _pushRoutes = PushTapRoutes();
  bool _reportedNoOnvifCameras = false;
  int _cameraSyncVersion = 0;

  Future<void> _syncCameraMonitoring(List<Camera> cameras) async {
    final version = ++_cameraSyncVersion;
    bool current() => mounted && version == _cameraSyncVersion;
    unawaited(_automaticMonitoring.updateCameras(cameras));
    final onvifCameras = cameras
        .where(
          (camera) =>
              camera.connectionType == CameraConnectionType.onvif &&
              camera.motionDetectionEnabled &&
              camera.monitoringMode == CameraMonitoringMode.app,
        )
        .toList();

    final desiredCameraIds = onvifCameras.map((camera) => camera.id).toSet();

    final activeCameraIds = _cameraMonitoringService.activeCameraIds;

    final cameraIdsToStop = activeCameraIds.difference(desiredCameraIds);

    for (final cameraId in cameraIdsToStop) {
      if (!current()) return;
      await _cameraMonitoringService.stopCamera(cameraId);
    }

    if (onvifCameras.isEmpty) {
      if (!_reportedNoOnvifCameras) {
        _reportedNoOnvifCameras = true;

        debugPrint(
          'CAMERA MONITORING: '
          'brak kamer ONVIF do monitorowania '
          'w aplikacji',
        );
      }

      return;
    }

    _reportedNoOnvifCameras = false;

    for (final camera in onvifCameras) {
      if (!current()) return;
      try {
        await _cameraMonitoringService.start(camera);
      } catch (error, stackTrace) {
        debugPrint(
          'CAMERA MONITORING APP ERROR '
          '[${camera.id}]: '
          '$error',
        );

        debugPrint(
          'CAMERA MONITORING APP STACKTRACE '
          '[${camera.id}]: '
          '$stackTrace',
        );
      }
    }
  }

  @override
  void initState() {
    super.initState();

    WidgetsBinding.instance.addObserver(this);
    _monitoringGeneration = _automaticMonitoring.begin();
    _automaticMonitoring.setForeground(
      WidgetsBinding.instance.lifecycleState == null ||
          WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed,
    );
    _bridgesSubscription = BridgeService().watchBridges().listen(
      (bridges) => unawaited(_automaticMonitoring.updateBridges(bridges)),
      onError: (Object _) =>
          unawaited(_automaticMonitoring.updateBridges(const [])),
    );

    appState = AppState(currentUser: widget.currentUser);

    _incidentsStream = _incidentService.watchIncidents();

    _camerasSubscription = _cameraService.watchCameras().listen(
      (cameras) {
        unawaited(_syncCameraMonitoring(cameras));
      },
      onError: (Object error, StackTrace stackTrace) {
        debugPrint(
          'CAMERA MONITORING CAMERAS ERROR: '
          '$error',
        );

        debugPrint('$stackTrace');
      },
    );

    // Odświeżamy status również wtedy,

    // Odświeżamy status również wtedy,
    // gdy zgłoszenie wygaśnie tylko przez czas,
    // bez żadnej zmiany dokumentu w Firestore.
    _incidentStatusTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted) {
        setState(() {});
      }
    });

    _pushNotificationService.taps.addListener(_openPendingTap);
    WidgetsBinding.instance.addPostFrameCallback((_) => _openPendingTap());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _automaticMonitoring.setForeground(state == AppLifecycleState.resumed);
  }

  @override
  void dispose() {
    _cameraSyncVersion++;
    WidgetsBinding.instance.removeObserver(this);
    _automaticMonitoring.end(_monitoringGeneration);
    unawaited(_bridgesSubscription?.cancel());
    _incidentStatusTimer?.cancel();

    unawaited(_camerasSubscription?.cancel());

    unawaited(_cameraMonitoringService.dispose());

    _pushNotificationService.taps.removeListener(_openPendingTap);

    appState.dispose();

    super.dispose();
  }

  bool _hasActiveIncident(List<Incident> incidents) {
    final now = DateTime.now();

    return incidents.any((incident) {
      final expiresAt = incident.expiresAt;

      return incident.status == IncidentStatus.active &&
          expiresAt != null &&
          expiresAt.isAfter(now);
    });
  }

  void _openPendingTap() {
    if (!mounted ||
        FirebaseAuth.instance.currentUser?.uid != widget.currentUser.id) {
      return;
    }
    final target = _pushNotificationService.taps.take();
    if (target == null) return;
    final camera = target.destination == PushDestination.cameraEvent;
    setState(() => selectedIndex = camera ? 0 : 1);
    final uid = widget.currentUser.id;
    _pushRoutes.show(
      Navigator.of(context),
      target,
      (_) => StreamBuilder<User?>(
        stream: FirebaseAuth.instance.authStateChanges(),
        initialData: FirebaseAuth.instance.currentUser,
        builder: (context, snapshot) {
          if (snapshot.data?.uid != uid) {
            return Scaffold(
              appBar: AppBar(),
              body: const Center(
                child: Text('To powiadomienie jest niedostępne na tym koncie.'),
              ),
            );
          }
          if (camera) return CameraEventDetailsScreen(eventId: target.id);
          return IncidentAlertScreen(
            incidentId: target.id,
            uid: uid,
            openChat: target.destination == PushDestination.chat,
          );
        },
      ),
    );
  }

  Widget _buildIncidentsIcon({
    required bool selected,
    required bool hasActiveIncident,
  }) {
    return SizedBox(
      width: 24,
      height: 24,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Center(
            child: Icon(
              selected ? Icons.warning_amber : Icons.warning_amber_outlined,
            ),
          ),
          if (hasActiveIncident)
            Positioned(
              top: -8,
              right: -20,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                decoration: BoxDecoration(
                  color: Colors.deepOrange,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Text(
                  'TRWA',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 8,
                    fontWeight: FontWeight.w700,
                    height: 1,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: AnimatedBuilder(
        animation: appState,
        builder: (context, _) {
          final pages = [
            CamerasScreen(isVisible: selectedIndex == 0),
            IncidentsScreen(appState: appState),
            CommunityScreen(appState: appState),
            ProfileScreen(appState: appState),
          ];

          return IndexedStack(index: selectedIndex, children: pages);
        },
      ),
      bottomNavigationBar: StreamBuilder<List<Incident>>(
        stream: _incidentsStream,
        builder: (context, snapshot) {
          final incidents = snapshot.data ?? const <Incident>[];

          final hasActiveIncident = _hasActiveIncident(incidents);

          return NavigationBar(
            height: 80,
            selectedIndex: selectedIndex,
            onDestinationSelected: (index) {
              setState(() {
                selectedIndex = index;
              });
            },
            destinations: [
              const NavigationDestination(
                icon: Icon(Icons.videocam_outlined),
                selectedIcon: Icon(Icons.videocam),
                label: 'Kamery',
              ),
              NavigationDestination(
                icon: _buildIncidentsIcon(
                  selected: false,
                  hasActiveIncident: hasActiveIncident,
                ),
                selectedIcon: _buildIncidentsIcon(
                  selected: true,
                  hasActiveIncident: hasActiveIncident,
                ),
                label: 'Zgłoszenia',
              ),
              const NavigationDestination(
                icon: Icon(Icons.groups_outlined),
                selectedIcon: Icon(Icons.groups),
                label: 'Społeczność',
              ),
              const NavigationDestination(
                icon: Icon(Icons.person_outline),
                selectedIcon: Icon(Icons.person),
                label: 'Profil',
              ),
            ],
          );
        },
      ),
    );
  }
}
