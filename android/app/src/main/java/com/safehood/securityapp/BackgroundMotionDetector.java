package com.safehood.securityapp;

import java.util.Arrays;

/** Same two-sample motion threshold as the SafeHood camera preview. */
final class BackgroundMotionDetector {
  static final int WIDTH = 64;
  static final int HEIGHT = 36;
  static final int PIXELS = WIDTH * HEIGHT;

  private final int[] deltas = new int[511];
  private final int[] regions = new int[4];
  private final int[] edges = new int[4];
  private byte[] reference;
  private int changedFrames;
  private int quietFrames;
  private boolean episode;

  boolean hasPendingMotion() {
    return changedFrames > 0 && !episode;
  }

  void reset() {
    reference = null;
    changedFrames = 0;
    quietFrames = 0;
    episode = false;
  }

  boolean add(byte[] frame) {
    if (frame.length != PIXELS) return false;
    int low = 255;
    int high = 0;
    for (byte sample : frame) {
      low = Math.min(low, sample & 255);
      high = Math.max(high, sample & 255);
    }
    if ((high < 6 || low > 249) && high - low <= 3) {
      reset();
      return false;
    }
    if (reference == null) {
      reference = frame;
      return false;
    }
    Arrays.fill(deltas, 0);
    int brightened = 0;
    int darkened = 0;
    for (int i = 0; i < PIXELS; i++) {
      int delta = (frame[i] & 255) - (reference[i] & 255);
      deltas[delta + 255]++;
      if (delta >= 24) brightened++;
      if (delta <= -24) darkened++;
    }
    // Use the median so a large local object does not bias exposure correction.
    int bin = 0;
    int seen = deltas[0];
    while (seen < PIXELS / 2) seen += deltas[++bin];
    int upper = bin;
    if (seen == PIXELS / 2) {
      do { upper++; } while (deltas[upper] == 0);
    }
    int exposure = (bin + upper - 510) / 2;
    Arrays.fill(regions, 0);
    Arrays.fill(edges, 0);
    int changed = 0;
    for (int i = 0; i < PIXELS; i++) {
      if (Math.abs((frame[i] & 255) - (reference[i] & 255) - exposure) < 24) continue;
      changed++;
      int x = i % WIDTH;
      int region = (i >= PIXELS / 2 ? 2 : 0) + (x >= WIDTH / 2 ? 1 : 0);
      regions[region]++;
      if (x < 4 || x >= WIDTH - 4) edges[region]++;
    }
    int rawChanges = brightened + darkened;
    boolean widespread = rawChanges > 0
        && (brightened * 10 >= rawChanges * 9 || darkened * 10 >= rawChanges * 9);
    for (int i = 0; i < regions.length; i++) {
      widespread &= regions[i] * 100 >= (PIXELS / 4) * 35 && edges[i] >= HEIGHT / 2;
    }
    boolean sceneCut = rawChanges * 100 >= PIXELS * 80
        && brightened * 100 >= PIXELS * 15 && darkened * 100 >= PIXELS * 15;
    if (changed * 100 >= PIXELS * 80 || sceneCut || widespread) {
      // Rebase after a scene reset or a widespread, one-direction lighting change.
      reset();
      reference = frame;
      return false;
    }
    boolean moving = changed * 100 >= PIXELS * 7;
    if (episode) {
      reference = frame;
      quietFrames = moving ? 0 : quietFrames + 1;
      if (quietFrames == 3) {
        quietFrames = 0;
        episode = false;
      }
      return false;
    }
    if (!moving) {
      reference = frame;
      changedFrames = 0;
      return false;
    }
    if (++changedFrames < 2) return false;
    changedFrames = 0;
    episode = true;
    reference = frame;
    return true;
  }
}
