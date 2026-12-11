package com.safehood.securityapp;

import android.content.Context;
import android.net.Uri;
import android.os.SystemClock;
import android.util.Log;
import android.view.Surface;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.analytics.AnalyticsListener;
import androidx.media3.exoplayer.rtsp.RtspMediaSource;
import io.flutter.plugin.common.BinaryMessenger;
import io.flutter.plugin.common.MethodCall;
import io.flutter.plugin.common.MethodChannel;
import io.flutter.plugins.videoplayer.CameraRtspRenderers;
import io.flutter.view.TextureRegistry;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.Map;
import java.util.HashMap;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import javax.net.SocketFactory;

/** One foreground player. Sockets belong to the identified local Wi-Fi, not the process. */
@UnstableApi
public final class LocalCameraPlayerChannel implements AutoCloseable {
    private static final String RTSP_LOG = "SafeHoodRtsp";
    private static final Pattern RTSP_REPLY =
            Pattern.compile("(OPTIONS|DESCRIBE|SETUP|PLAY) ([45][0-9]{2})");
    private final Context context;
    private final TextureRegistry textures;
    private final MethodChannel channel;
    private final java.util.concurrent.ExecutorService resolver = Executors.newSingleThreadExecutor();
    private final android.os.Handler main = new android.os.Handler(android.os.Looper.getMainLooper());
    private Preview preview;

    public LocalCameraPlayerChannel(Context context, BinaryMessenger messenger, TextureRegistry textures) {
        this.context = context.getApplicationContext();
        this.textures = textures;
        channel = new MethodChannel(messenger, "safehood/local_camera_player");
        channel.setMethodCallHandler(this::handle);
    }

    private void handle(MethodCall call, MethodChannel.Result reply) {
        try {
            switch (call.method) {
                case "refreshReolink" -> {
                    final String uid = call.argument("uid");
                    final var stored = LocalCameraChannel.localUri(call.argument("uri"));
                    final String login = stored.getUserInfo();
                    if (uid == null || !uid.matches("[A-Z0-9]{16}") || login == null
                            || !login.startsWith("admin:") || login.length() <= 6) {
                        reply.error("authFailed", null, null);
                        return;
                    }
                    resolver.execute(() -> {
                        try {
                            final String rtsp = new ReolinkLanSetup(context).refreshRtsp(uid, login.substring(6));
                            main.post(() -> reply.success(rtsp));
                        } catch (ReolinkLanWire.Failure error) {
                            main.post(() -> reply.error(error.code, null, null));
                        } catch (Exception error) {
                            main.post(() -> reply.error("notFoundLan", null, null));
                        }
                    });
                }
                case "resolveOnvif" -> {
                    final String endpoint = call.argument("endpoint");
                    final String username = call.argument("username");
                    final String password = call.argument("password");
                    resolver.execute(() -> {
                        try {
                            final String uri = LocalOnvifResolver.resolve(context, endpoint, username, password);
                            main.post(() -> reply.success(uri));
                        } catch (ReolinkLanWire.Failure error) {
                            main.post(() -> reply.error(error.code, null, null));
                        } catch (Exception error) {
                            main.post(() -> reply.error("noOnvifStream", null, null));
                        }
                    });
                }
                case "open" -> {
                    final var uri = LocalCameraChannel.localUri(call.argument("uri"));
                    final var host = CameraLocalNetwork.ipv4(uri.getHost());
                    final var link = CameraLocalNetwork.forHost(context, host);
                    final boolean udp = Boolean.TRUE.equals(call.argument("tryUdp"));
                    final boolean software = Boolean.TRUE.equals(call.argument("preferSoftware"));
                    // The UDP socket is opened by Media3, outside our TCP socket factory.
                    if (udp && !CameraLocalNetwork.isDefault(context, link)) {
                        throw new ReolinkLanWire.Failure("udpNeedsDefaultWifi");
                    }
                    final int port = uri.getPort() == -1 ? 554 : uri.getPort();
                    release();
                    preview = new Preview(uri.toASCIIString(), new CameraSockets(
                            link.network().getSocketFactory(), host, port), port, udp, software);
                    reply.success(preview.texture.id());
                }
                case "state" -> {
                    final Number id = call.argument("id");
                    if (preview == null || id == null || id.longValue() != preview.texture.id()) {
                        reply.error("stopped", null, null);
                    } else {
                        reply.success(preview.state());
                    }
                }
                case "stop" -> {
                    final Number id = call.argument("id");
                    if (preview != null && id != null && id.longValue() == preview.texture.id()) release();
                    reply.success(null);
                }
                default -> reply.notImplemented();
            }
        } catch (ReolinkLanWire.Failure error) {
            reply.error(error.code, null, null);
        } catch (Exception error) {
            reply.error("playback", null, null);
        }
    }

    private final class Preview implements Player.Listener, TextureRegistry.SurfaceProducer.Callback {
        final TextureRegistry.SurfaceProducer texture;
        final ExoPlayer player;
        final CameraSockets sockets;
        final long openedAt = SystemClock.elapsedRealtime();
        Surface surface;
        boolean firstFrame;
        boolean hasVideoTrack;
        boolean failed;
        Integer errorCode;
        Integer rtspStatus;
        final int port;
        final boolean udp;
        final boolean software;
        boolean released;
        int width = 640;
        int height = 360;
        final AnalyticsListener frameListener = new AnalyticsListener() {
            @Override public void onRenderedFirstFrame(
                    EventTime eventTime, Object output, long renderTimeMs) {
                if (!released && surface != null && output == surface) firstFrame = true;
            }
        };

        Preview(String uri, CameraSockets sockets, int port, boolean udp, boolean software) {
            this.sockets = sockets;
            this.port = port;
            this.udp = udp;
            this.software = software;
            texture = textures.createSurfaceProducer();
            ExoPlayer instance = null;
            try {
                texture.setSize(width, height);
                instance = new ExoPlayer.Builder(context,
                        CameraRtspRenderers.create(context, software)).build();
                player = instance;
                player.addListener(this);
                player.addAnalyticsListener(frameListener);
                texture.setCallback(this);
                attachSurface();
                player.setVolume(0);
                player.setMediaSource(new RtspMediaSource.Factory()
                        .setForceUseRtpTcp(!udp).setSocketFactory(sockets)
                        .setDebugLoggingEnabled(false).setTimeoutMs(8000)
                        .createMediaSource(MediaItem.fromUri(Uri.parse(uri))));
                player.prepare();
                player.play();
            } catch (RuntimeException failed) {
                if (instance != null) instance.release();
                texture.release();
                throw failed;
            }
        }

        @Override public void onVideoSizeChanged(VideoSize size) {
            if (!released && size.width > 0 && size.height > 0
                    && (width != size.width || height != size.height)) {
                width = size.width;
                height = size.height;
                texture.setSize(width, height);
                // setSize only requests a resize. The next getSurface may provide
                // a new buffer queue, which must be attached to the decoder.
                if (surface != null) attachSurface();
            }
        }

        @Override public void onTracksChanged(Tracks tracks) {
            hasVideoTrack = tracks.isTypeSelected(C.TRACK_TYPE_VIDEO);
        }

        private void attachSurface() {
            final Surface next = texture.getSurface();
            if (next == surface) return;
            firstFrame = false;
            surface = next;
            player.setVideoSurface(next);
        }

        @Override public void onPlayerError(PlaybackException error) {
            errorCode = error.errorCode;
            failed = true;
            // Report only recognized protocol replies and exception types, never
            // camera-provided text, URLs, credentials or RTSP headers.
            final var causes = new StringBuilder();
            String reply = "";
            Throwable cause = error.getCause();
            for (int i = 0; cause != null && i < 6; i++, cause = cause.getCause()) {
                if (i != 0) causes.append('>');
                causes.append(cause.getClass().getSimpleName());
                if (!(cause instanceof RtspMediaSource.RtspPlaybackException)) continue;
                final String message = cause.getMessage();
                if (message == null) continue;
                final var match = RTSP_REPLY.matcher(message);
                if (match.matches()) {
                    reply = " rtsp=" + match.group(1) + "/" + match.group(2);
                    rtspStatus = Integer.parseInt(match.group(2));
                }
            }
            Log.w(RTSP_LOG, stages() + " code=" + errorCode + reply + " cause=" + causes);
        }

        @Override public void onSurfaceAvailable() {
            if (!released) attachSurface();
        }

        @Override public void onSurfaceCleanup() {
            if (!released) {
                firstFrame = false;
                surface = null;
                player.clearVideoSurface();
            }
        }

        Map<String, Object> state() {
            final var state = new HashMap<String, Object>();
            state.put("rendered", firstFrame && player.isPlaying());
            if (errorCode != null) state.put("errorCode", errorCode);
            if (rtspStatus != null) state.put("rtspStatus", rtspStatus);
            state.put("hasVideoTrack", hasVideoTrack);
            state.put("width", width);
            state.put("height", height);
            state.put("failed", failed || player.getPlaybackState() == Player.STATE_ENDED);
            return state;
        }

        private String stages() {
            return "port=" + port + " transport=" + (udp ? "udp" : "tcp")
                    + " decoder=" + (software ? "software-first" : "default")
                    + " connected=" + sockets.connected + " videoTrack=" + hasVideoTrack
                    + " frame=" + firstFrame;
        }

        void close() {
            if (!failed && !player.isPlaying()
                    && SystemClock.elapsedRealtime() - openedAt >= 7000) {
                Log.w(RTSP_LOG, stages() + " no-playing-frame");
            }
            released = true;
            texture.setCallback(null);
            player.removeListener(this);
            player.removeAnalyticsListener(frameListener);
            player.clearVideoSurface();
            player.release();
            texture.release();
        }
    }

    static final class CameraSockets extends SocketFactory {
        private final SocketFactory base;
        private final InetAddress host;
        private final int port;
        private volatile boolean connected;

        CameraSockets(SocketFactory base, InetAddress host, int port) {
            this.base = base;
            this.host = host;
            this.port = port;
        }

        @Override public Socket createSocket(String address, int port) throws IOException {
            // Never resolve camera-supplied aliases or follow a redirect off target.
            return createSocket(CameraLocalNetwork.ipv4(address), port);
        }

        @Override public Socket createSocket(InetAddress address, int port) throws IOException {
            if (!host.equals(address) || this.port != port) throw new IOException("RTSP destination");
            final Socket socket = base.createSocket();
            try {
                socket.connect(new InetSocketAddress(host, port), 4000);
                connected = true;
                return socket;
            } catch (IOException failed) {
                socket.close();
                throw failed;
            }
        }

        @Override public Socket createSocket() throws IOException { throw new IOException("RTSP destination"); }
        @Override public Socket createSocket(String host, int port, InetAddress local, int localPort)
                throws IOException { throw new IOException("RTSP destination"); }
        @Override public Socket createSocket(InetAddress host, int port, InetAddress local, int localPort)
                throws IOException { throw new IOException("RTSP destination"); }
    }

    private void release() {
        final Preview old = preview;
        preview = null;
        if (old != null) old.close();
    }

    @Override public void close() {
        channel.setMethodCallHandler(null);
        resolver.shutdownNow();
        release();
    }
}
