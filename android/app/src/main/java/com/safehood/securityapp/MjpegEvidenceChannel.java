package com.safehood.securityapp;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.Build;
import io.flutter.plugin.common.BinaryMessenger;
import io.flutter.plugin.common.MethodCall;
import io.flutter.plugin.common.MethodChannel;
import io.flutter.plugin.common.StandardMethodCodec;
import java.io.ByteArrayOutputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Builds event media on a serial worker so compression never blocks the preview. */
final class MjpegEvidenceChannel {
  private static final String ALERT_CHANNEL = "safehood_camera_alerts";
  private final Context context;
  private final MethodChannel channel;

  MjpegEvidenceChannel(Context context, BinaryMessenger messenger) {
    this.context = context.getApplicationContext();
    channel = new MethodChannel(messenger, "safehood/mjpeg_evidence",
        StandardMethodCodec.INSTANCE, messenger.makeBackgroundTaskQueue());
    channel.setMethodCallHandler(this::handle);
  }

  private void handle(MethodCall call, MethodChannel.Result result) {
    if ("notify".equals(call.method)) {
      try {
        notifyMotion(call.argument("eventId"), call.argument("cameraName"));
        result.success(null);
      } catch (RuntimeException error) {
        result.error("mjpeg_notification", "Powiadomienie jest niedostępne.", null);
      }
      return;
    }
    if (!"encode".equals(call.method)) {
      result.notImplemented();
      return;
    }
    try {
      int width = call.argument("width");
      int height = call.argument("height");
      List<byte[]> frames = call.argument("frames");
      List<Integer> times = call.argument("times");
      if (width < 2 || width > 320 || height < 2 || height > 320 ||
          frames.isEmpty() || frames.size() > 8 || frames.size() != times.size()) {
        throw new IllegalArgumentException();
      }
      for (byte[] rgba : frames) {
        if (rgba.length != width * height * 4) throw new IllegalArgumentException();
      }
      Map<String, Object> evidence = new HashMap<>();
      int last = frames.size() - 1;
      evidence.put("jpeg", snapshot(width, height, frames.get(last)));
      try {
        evidence.put("mp4", MjpegMotionClip.encode(width, height, frames, times));
        evidence.put("prebufferMillis", times.get(last));
      } catch (Exception unavailable) {
        // Keep the snapshot even if a complete clip could not be encoded.
      }
      result.success(evidence);
    } catch (Exception invalid) {
      result.error("mjpeg_evidence", "Nie udało się przygotować materiału.", null);
    }
  }

  private void notifyMotion(String eventId, String cameraName) {
    NotificationManager manager = context.getSystemService(NotificationManager.class);
    if (!manager.areNotificationsEnabled()) return;
    Notification.Builder builder;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(new NotificationChannel(
          ALERT_CHANNEL, "Alerty kamer", NotificationManager.IMPORTANCE_HIGH));
      builder = new Notification.Builder(context, ALERT_CHANNEL);
    } else {
      builder = new Notification.Builder(context)
          .setPriority(Notification.PRIORITY_HIGH)
          .setDefaults(Notification.DEFAULT_ALL);
    }
    PendingIntent openApp = PendingIntent.getActivity(context, 0,
        new Intent(context, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
    manager.notify("camera_event_" + eventId, 0, builder
        .setSmallIcon(android.R.drawable.ic_menu_camera)
        .setContentTitle("Wykryto ruch")
        .setContentText(cameraName)
        .setVisibility(Notification.VISIBILITY_PRIVATE)
        .setOnlyAlertOnce(true)
        .setAutoCancel(true)
        .setContentIntent(openApp)
        .build());
  }

  private static byte[] snapshot(int width, int height, byte[] rgba) {
    int[] colors = new int[width * height];
    for (int i = 0; i < colors.length; i++) {
      int offset = i * 4;
      colors[i] = 0xff000000 | ((rgba[offset] & 255) << 16) |
          ((rgba[offset + 1] & 255) << 8) | (rgba[offset + 2] & 255);
    }
    Bitmap bitmap = Bitmap.createBitmap(colors, width, height, Bitmap.Config.ARGB_8888);
    try {
      ByteArrayOutputStream output = new ByteArrayOutputStream();
      if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 85, output)) {
        throw new IllegalStateException("JPEG");
      }
      return output.toByteArray();
    } finally {
      bitmap.recycle();
    }
  }

  void close() {
    channel.setMethodCallHandler(null);
  }
}
