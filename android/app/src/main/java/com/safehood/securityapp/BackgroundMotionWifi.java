package com.safehood.securityapp;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import java.net.Inet4Address;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Wi-Fi callbacks update the monitor on its main thread; never bind the whole process. */
final class BackgroundMotionWifi implements AutoCloseable {
    private static final class State {
        NetworkCapabilities capabilities;
        LinkProperties properties;
    }

    private final Context context;
    private final Handler main;
    private final ConnectivityManager manager;
    private final Inet4Address host;
    private final CameraWifiPin<Network> pin;
    private final Map<Network, State> observed = new HashMap<>();
    private final Runnable changed;
    private ConnectivityManager.NetworkCallback callback;
    private boolean closed;

    BackgroundMotionWifi(Context context, Handler main, Network initial,
            CameraWifiPin.Identity initialIdentity, Inet4Address host, Runnable changed) {
        this.context = context.getApplicationContext();
        this.main = main;
        this.manager = context.getSystemService(ConnectivityManager.class);
        this.host = host;
        this.pin = new CameraWifiPin<>(initial);
        this.pin.attach(initial, initialIdentity);
        this.changed = changed;
    }

    void start() {
        currentLink(); // Capture an available identity before the first loss.
        final boolean includeWifiIdentity = Build.VERSION.SDK_INT >= 31
                && context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                    == PackageManager.PERMISSION_GRANTED;
        callback = includeWifiIdentity
                ? new Watcher(ConnectivityManager.NetworkCallback.FLAG_INCLUDE_LOCATION_INFO)
                : new Watcher();
        try {
            manager.registerNetworkCallback(new NetworkRequest.Builder()
                    .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
                    .build(), callback);
        } catch (RuntimeException unavailable) {
            callback = null; // The service also has a delayed fallback check.
        }
    }

    private final class Watcher extends ConnectivityManager.NetworkCallback {
        Watcher() { super(); }
        @android.annotation.TargetApi(31)
        Watcher(int flags) { super(flags); }

        @Override public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
            post(() -> observed.computeIfAbsent(network, ignored -> new State()).capabilities = caps);
        }

        @Override public void onLinkPropertiesChanged(Network network, LinkProperties props) {
            post(() -> observed.computeIfAbsent(network, ignored -> new State()).properties = props);
        }

        @Override public void onLost(Network network) {
            post(() -> {
                observed.remove(network);
                pin.lost(network);
            });
        }
    }

    private void post(Runnable update) {
        main.post(() -> {
            if (closed) return;
            update.run();
            changed.run();
        });
    }

    private void seedBoundNetwork() {
        Network network = pin.bound();
        if (network == null) return;
        NetworkCapabilities caps = manager.getNetworkCapabilities(network);
        if (caps == null) {
            observed.remove(network);
            pin.lost(network);
            return;
        }
        State state = observed.computeIfAbsent(network, ignored -> new State());
        state.capabilities = caps;
        state.properties = manager.getLinkProperties(network);
    }

    CameraLocalNetwork.Link currentLink() {
        if (closed) return null;
        final List<CameraLocalNetwork.Link> local = new ArrayList<>();
        if (callback == null) {
            seedBoundNetwork();
            local.addAll(CameraLocalNetwork.links(context));
        } else {
            observed.forEach((network, state) ->
                    local.addAll(CameraLocalNetwork.links(network, state.capabilities, state.properties)));
        }
        // One matching link per network. The camera must still be a local neighbor.
        Map<Network, CameraLocalNetwork.Link> routes = new HashMap<>();
        for (CameraLocalNetwork.Link link : local) {
            if (link.contains(host)) routes.putIfAbsent(link.network(), link);
        }
        var previous = routes.get(pin.bound());
        if (previous != null) {
            if (!pin.hasIdentity()) pin.attach(previous.network(), identity(previous, local));
            return previous;
        }
        CameraLocalNetwork.Link replacement = null;
        CameraWifiPin.Identity identity = null;
        for (CameraLocalNetwork.Link link : routes.values()) {
            CameraWifiPin.Identity candidate = identity(link, local);
            if (!pin.matches(candidate)) continue;
            if (replacement != null) return null;
            replacement = link;
            identity = candidate;
        }
        return replacement != null && pin.attach(replacement.network(), identity) ? replacement : null;
    }

    private CameraWifiPin.Identity identity(CameraLocalNetwork.Link link,
            List<CameraLocalNetwork.Link> local) {
        State state = observed.get(link.network());
        if (Build.VERSION.SDK_INT >= 29 && state != null && state.capabilities != null
                && state.capabilities.getTransportInfo() instanceof WifiInfo wifi) {
            var identity = CameraWifiPin.Identity.from(wifi.getNetworkId(), wifi.getSSID(), wifi.getBSSID());
            if (identity != null) return identity;
        }
        return primaryIdentity(context, manager, link, local);
    }

    static CameraWifiPin.Identity initialIdentity(Context context, CameraLocalNetwork.Link link) {
        return primaryIdentity(context, context.getSystemService(ConnectivityManager.class),
                link, CameraLocalNetwork.links(context));
    }

    @SuppressWarnings("deprecation") // Legacy primary Wi-Fi info, as a scoped fallback.
    private static CameraWifiPin.Identity primaryIdentity(Context context, ConnectivityManager connectivity,
            CameraLocalNetwork.Link link, List<CameraLocalNetwork.Link> local) {
        // Legacy Wi-Fi info describes only the primary association. Use it
        // only when it cannot be confused with another Wi-Fi association.
        if (local.stream().anyMatch(candidate -> !candidate.network().equals(link.network()))
                || (Build.VERSION.SDK_INT >= 31 && !link.network().equals(connectivity.getActiveNetwork()))) {
            return null;
        }
        try {
            var manager = context.getSystemService(WifiManager.class);
            WifiInfo wifi = manager == null ? null : manager.getConnectionInfo();
            if (wifi == null) return null;
            byte[] ip = link.address().getAddress();
            int address = (ip[0] & 255) | ((ip[1] & 255) << 8)
                    | ((ip[2] & 255) << 16) | ((ip[3] & 255) << 24);
            if (wifi.getIpAddress() != address) return null;
            return CameraWifiPin.Identity.from(wifi.getNetworkId(), wifi.getSSID(), wifi.getBSSID());
        } catch (RuntimeException unavailable) {
            return null;
        }
    }

    @Override public void close() {
        closed = true;
        if (callback != null) {
            try {
                manager.unregisterNetworkCallback(callback);
            } catch (IllegalArgumentException alreadyUnregistered) {
                // A failed network registration can be cleaned up by Android first.
            }
        }
        callback = null;
        observed.clear();
    }
}
