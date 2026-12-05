# First setup of a camera without Ethernet

In the Android app, use **Dodaj kamerę → Połącz nową kamerę z Wi‑Fi**.
Put the camera into its pairing mode as described by its manufacturer. The
wizard starts scanning and suggests likely camera networks. Select your
camera's network. Use **Pokaż inne sieci w pobliżu** for an uncommon name.
Android asks for permission to scan nearby Wi-Fi and to temporarily join
the selected hotspot. The scan lists Wi-Fi access points; an access point
is identified as a compatible camera only after it answers a read-only probe.

SafeHood tries the camera's gateway or other on-link IPv4 address. The
app selects a provisioning method automatically. For the supported
`robot…` hotspot profile, it tries DVRIP before ONVIF. For ONVIF Wi‑Fi setup,
the service must report a single configurable wireless interface over HTTP.
The app asks for camera credentials if needed. A manual address is available
for cases where the automatic check cannot find a service.

For the Motorola FOCUS72-W pilot, the `CameraHD-0172…` hotspot must match
the camera's radio address and the camera must identify itself as firmware
03.10.34. SafeHood checks that the camera can see the selected home network
before it passes the Wi-Fi settings. It accepts both bare and quoted SSIDs
from the camera, and retries the read briefly in case the scan is still
running. Use a visible 2.4 GHz WPA2-Personal
network. This legacy setup currently accepts letters A–Z (either case), digits,
spaces, dots, underscores and hyphens in the network name and passphrase.
It does not set a camera account or use a vendor account. Treat the home
network and LIVE image as separate checks; the pilot does not imply either
has been verified on hardware.

After the app identifies the camera, enter the SSID and password of a
supported **WPA2-Personal** network. The app requests DHCP and changes
only the verified wireless interface. If the camera requests a reboot after
accepting the configuration, the wizard handles it. A lost reply is treated
as unconfirmed: the app searches the home network before another write is
attempted. Select your camera from the results and verify that video plays
before saving.

The app does not store Wi-Fi passwords or send them to Firebase or Bridge.
The setup socket is scoped to the selected Android network and on-link
IPv4 addresses; other SafeHood connections keep their regular routes.
SOAP over HTTP is not encrypted by TLS. On an open camera hotspot, the
Wi-Fi password is not encrypted in transit, so only use the feature with
a trusted camera in a trusted setting. Credentials stay in memory for the
current step and are dropped when setup ends or is cancelled.

A camera without a supported provisioning method needs a separate
integration to be set up entirely in SafeHood. Support for local video does not imply support for
Wi-Fi setup. Android 10+ is required for this wizard. The existing discovery
and settings flows still apply to cameras already in the home network.

## When a camera counts as supported

Starting with a camera in pairing mode and disconnected from Ethernet,
the phone uses only SafeHood to send the Wi-Fi settings, find the same
camera on the home network and open a moving LIVE image. Close and reopen
LIVE to confirm the feed can start again without the camera hotspot. A
manufacturer app, vendor account, USB forward or SafeHood Bridge cannot
be a prerequisite for this test. Bridge monitoring and AI are separate.

| Test camera | Confirmed | Still to verify |
| --- | --- | --- |
| Motorola FOCUS72-W (03.10.34) | Xiaomi sees the camera hotspot and the camera lists the current home network. In the previous manual trial the camera acknowledged the settings and got a DHCP lease on a test hotspot after restarting, but disconnected later. | Run the new SafeHood setup path on this firmware. Confirm the same camera stays reachable on the home network after restart with Hubble closed, then verify direct moving LIVE video. The earlier Hubble relay does not confirm a direct stream. |
| NVT | SafeHood discovered its ONVIF endpoint with Ethernet connected. | Whether its pairing mode broadcasts a hotspot with ONVIF Wi-Fi configuration, and whether LIVE works over Wi-Fi after this setup. |

## Verification

- Run `flutter analyze` and
  `flutter test test/features/cameras/presentation/camera_pairing_screen_test.dart`.
- The standalone JVM check in `test/native/CameraPairingOnvifTest.java`
  exercises the SOAP request, authentication, rejection of wired and
  ambiguous interfaces, lost reply handling and HTTP framing.
- `test/native/CameraPairingMotorolaTest.java` checks that this setup path
  requires the known profile and a visible network, and checks when a missing
  reply must stop the write or restart sequence.
- On Android hardware, start with a supported camera in pairing mode and
  no Ethernet. Join the camera hotspot, configure a test Wi-Fi network,
  then verify the camera appears there and opens LIVE. Also try cancelling
  at the Android confirmation dialog and verify home Wi-Fi stays usable.

References: [Android Wi-Fi scan](https://developer.android.com/develop/connectivity/wifi/wifi-scan),
[Android local-only Wi-Fi connection](https://developer.android.com/develop/connectivity/wifi/wifi-bootstrap),
[ONVIF Core Specification, 8.2.11 and 8.2.22](https://www.onvif.org/specs/core/ONVIF-Core-Specification.pdf).
