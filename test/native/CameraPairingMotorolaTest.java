package com.safehood.securityapp;

import java.io.IOException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

public final class CameraPairingMotorolaTest {
    private static final String VERSION = "get_version: 03.10.34\r\n";
    private static final String HOME = "Dom Test";
    private static final String PASSWORD = "Testwifi-123";
    private static final String LIST = "<wifi_list><wifi><ssid>Dom Test</ssid></wifi></wifi_list>";

    public static void main(String[] args) throws Exception {
        check(CameraPairingMotorola.matchesHotspot("CameraHD-0172A1B2C3", "00:0A:E2:A1:B2:C3"));
        check(!CameraPairingMotorola.matchesHotspot("CameraHD-0172A1B2C3", "00:0A:E2:11:22:33"));
        check(!CameraPairingMotorola.matchesHotspot("CameraHD-0066A1B2C3", "00:0A:E2:A1:B2:C3"));

        final var good = new Camera(VERSION, LIST, "setup_wireless_save: 0", "restart_system: 0");
        good.client.inspect();
        check(good.calls.equals(List.of("get_version")));
        good.calls.clear();
        check(good.client.configure(HOME, PASSWORD) == CameraPairingOnvif.Outcome.ACCEPTED);
        check(good.calls.equals(List.of("get_version", "get_rt_list", "setup_wireless_save", "restart_system")));
        check(good.setupValue.equals("1002000081200000000000" + HOME + PASSWORD));

        final String longSsid = "12345678901234567890123456789012";
        final String quotedList = "\ufeff<wl><w><s>&quot;" + longSsid + "&quot;</s></w></wl>";
        final var delayedList = new Camera(VERSION, List.of("<wl><n>0</n></wl>", quotedList),
                "setup_wireless_save: 0", "restart_system: 0");
        check(delayedList.client.configure(longSsid, PASSWORD) == CameraPairingOnvif.Outcome.ACCEPTED);
        check(delayedList.calls.equals(List.of("get_version", "get_rt_list", "get_rt_list",
                "setup_wireless_save", "restart_system")));
        check(delayedList.setupValue.equals("1002000321200000000000" + longSsid + PASSWORD));

        final var unknownFirmware = new Camera("get_version: 09.01.00", LIST, null, null);
        rejected(unknownFirmware, HOME, PASSWORD, "motorolaProfile");
        check(unknownFirmware.calls.equals(List.of("get_version")));
        final var unknownSsid = new Camera(VERSION, "<wl><w><s>\"Dom Test \"</s></w></wl>", null, null);
        rejected(unknownSsid, HOME, PASSWORD, "motorolaHomeNetwork");
        check(unknownSsid.calls.equals(List.of("get_version", "get_rt_list", "get_rt_list", "get_rt_list")));
        final var untrustedList = new Camera(VERSION, "<!DOCTYPE wifi_list>" + LIST, null, null);
        rejected(untrustedList, HOME, PASSWORD, "motorolaNetworkListUnreadable");
        check(untrustedList.calls.equals(List.of("get_version", "get_rt_list", "get_rt_list", "get_rt_list")));
        final var badInput = new Camera(VERSION, LIST, null, null);
        rejected(badInput, HOME, "Testwifi&123", "motorolaWifiFormat");
        check(badInput.calls.isEmpty());

        final var rejected = new Camera(VERSION, LIST, "setup_wireless_save: -1", null);
        rejected(rejected, HOME, PASSWORD, "motorolaWifiRejected");
        check(rejected.calls.equals(List.of("get_version", "get_rt_list", "setup_wireless_save")));
        final var lostSave = new Camera(VERSION, LIST, null, null);
        check(lostSave.client.configure(HOME, PASSWORD) == CameraPairingOnvif.Outcome.UNCONFIRMED);
        check(lostSave.calls.equals(List.of("get_version", "get_rt_list", "setup_wireless_save")));
        final var lostReboot = new Camera(VERSION, "<wl><w><s>Dom Test</s></w></wl>", "setup_wireless_save: 0", null);
        check(lostReboot.client.configure(HOME, PASSWORD) == CameraPairingOnvif.Outcome.UNCONFIRMED);
        check(lostReboot.calls.equals(List.of("get_version", "get_rt_list", "setup_wireless_save", "restart_system")));
        System.out.println("Motorola pairing tests passed");
    }

    private static void rejected(Camera camera, String name, String password, String code) throws Exception {
        try {
            camera.client.configure(name, password);
            throw new AssertionError("Expected " + code);
        } catch (CameraPairingOnvif.PairingException expected) {
            check(code.equals(expected.code));
        }
    }

    private static void check(boolean condition) {
        if (!condition) throw new AssertionError();
    }

    private static final class Camera {
        final List<String> calls = new ArrayList<>();
        final CameraPairingMotorola client;
        String setupValue;
        private int listsRead;

        Camera(String version, String list, String saved, String restarted) {
            this(version, List.of(list), saved, restarted);
        }

        Camera(String version, List<String> lists, String saved, String restarted) {
            client = new CameraPairingMotorola(endpoint -> {
                final String command = endpoint.substring(endpoint.indexOf("&command=") + 9).split("&", 2)[0];
                calls.add(command);
                final String response = switch (command) {
                    case "get_version" -> version;
                    case "get_rt_list" -> lists.get(Math.min(listsRead++, lists.size() - 1));
                    case "setup_wireless_save" -> {
                        setupValue = URLDecoder.decode(endpoint.split("&setup=", 2)[1], StandardCharsets.UTF_8);
                        yield saved;
                    }
                    case "restart_system" -> restarted;
                    default -> throw new AssertionError("Unexpected camera request");
                };
                if (response == null) throw new IOException("Camera lost connection");
                return new CameraPairingOnvif.Reply(200, List.of(), response.getBytes(StandardCharsets.UTF_8));
            });
        }
    }
}
