package com.safehood.securityapp

import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine

class MainActivity : FlutterActivity() {
    private var cameraPairing: CameraPairingChannel? = null
    private var reolinkPairing: ReolinkPairingChannel? = null
    private var localCameras: LocalCameraChannel? = null
    private var localPlayer: LocalCameraPlayerChannel? = null
    private var backgroundMotion: BackgroundMotionChannel? = null
    private var mjpegEvidence: MjpegEvidenceChannel? = null
    private var xmCamera: XmCameraChannel? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val messenger = flutterEngine.dartExecutor.binaryMessenger
        cameraPairing = CameraPairingChannel(this, messenger)
        reolinkPairing = ReolinkPairingChannel(this, messenger)
        localCameras = LocalCameraChannel(this, messenger)
        localPlayer = LocalCameraPlayerChannel(this, messenger, flutterEngine.renderer)
        backgroundMotion = BackgroundMotionChannel(this, messenger)
        mjpegEvidence = MjpegEvidenceChannel(this, messenger)
        xmCamera = XmCameraChannel(this, messenger)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        cameraPairing?.onPermissionResult(requestCode)
        reolinkPairing?.onPermissionResult(requestCode)
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        mjpegEvidence?.close()
        mjpegEvidence = null
        xmCamera?.close()
        xmCamera = null
        backgroundMotion?.close()
        backgroundMotion = null
        localPlayer?.close()
        localPlayer = null
        localCameras?.close()
        localCameras = null
        reolinkPairing?.close()
        reolinkPairing = null
        cameraPairing?.close()
        cameraPairing = null
        super.cleanUpFlutterEngine(flutterEngine)
    }
}
