package com.safehood.securityapp;

import java.util.Locale;
import java.util.Objects;

/** Remembers a Wi-Fi association without trusting a subnet or a new network handle. */
final class CameraWifiPin<T> {
    record Identity(int networkId, String ssid, String bssid) {
        static Identity from(int networkId, String ssid, String bssid) {
            if (networkId < 0 || ssid == null || ssid.isEmpty() || "<unknown ssid>".equals(ssid)
                    || bssid == null || !bssid.matches("(?i)[0-9a-f]{2}(:[0-9a-f]{2}){5}")) {
                return null;
            }
            String normalized = bssid.toLowerCase(Locale.ROOT);
            if ("02:00:00:00:00:00".equals(normalized)
                    || "00:00:00:00:00:00".equals(normalized)
                    || "ff:ff:ff:ff:ff:ff".equals(normalized)) return null;
            return new Identity(networkId, ssid, normalized);
        }
    }

    private T trusted;
    private Identity remembered;

    CameraWifiPin(T initial) {
        trusted = Objects.requireNonNull(initial);
    }

    T bound() { return trusted; }

    boolean isBound(T network) {
        return trusted != null && trusted.equals(network);
    }

    boolean hasIdentity() { return remembered != null; }

    boolean matches(Identity candidate) {
        return remembered != null && remembered.equals(candidate);
    }

    boolean attach(T network, Identity identity) {
        if (!isBound(network) && !matches(identity)) return false;
        trusted = network;
        if (remembered == null) remembered = identity;
        return true;
    }

    void lost(T network) {
        if (isBound(network)) trusted = null;
    }
}
