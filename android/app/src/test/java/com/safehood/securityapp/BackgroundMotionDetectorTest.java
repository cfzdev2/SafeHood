package com.safehood.securityapp;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import org.junit.Test;

public final class BackgroundMotionDetectorTest {
    private static byte[] picture(int light, boolean movement) {
        byte[] frame = new byte[BackgroundMotionDetector.PIXELS];
        Arrays.fill(frame, (byte) light);
        if (movement) Arrays.fill(frame, 0, 360, (byte) (light + 90));
        return frame;
    }

    @Test public void rejectsExposureChangesAndConfirmsOneEventPerEpisode() {
        var detector = new BackgroundMotionDetector();
        assertFalse(detector.add(picture(80, false)));
        assertFalse(detector.add(picture(150, false)));
        assertFalse(detector.add(picture(120, false)));
        assertFalse(detector.add(picture(120, true)));
        assertTrue(detector.add(picture(120, true)));
        assertFalse(detector.add(picture(120, false)));
        for (int i = 0; i < 3; i++) assertFalse(detector.add(picture(120, false)));
        assertFalse(detector.add(picture(120, true)));
        assertTrue(detector.add(picture(120, true)));
    }

    @Test public void rejectsBroadExposureStepButDetectsLargeCentralSubject() {
        var detector = new BackgroundMotionDetector();
        byte[] baseline = picture(100, false);
        byte[] nightMode = baseline.clone();
        byte[] subject = baseline.clone();
        for (int y = 0; y < BackgroundMotionDetector.HEIGHT; y++) {
            for (int x = 0; x < BackgroundMotionDetector.WIDTH; x++) {
                int i = y * BackgroundMotionDetector.WIDTH + x;
                if (y % 5 < 2) nightMode[i] = (byte) 180;
                if (y >= 6 && y < 30 && x >= 10 && x < 54) subject[i] = (byte) 200;
            }
        }
        for (byte[] frame : new byte[][] {baseline, nightMode, nightMode, baseline, baseline}) {
            assertFalse(detector.add(frame));
            assertFalse(detector.hasPendingMotion());
        }
        assertFalse(detector.add(subject));
        assertTrue(detector.hasPendingMotion());
        assertTrue(detector.add(subject));
    }

    @Test public void wholeFrameDiscontinuityDoesNotProduceMotionOnTheReturnToVideo() {
        var detector = new BackgroundMotionDetector();
        byte[] first = new byte[BackgroundMotionDetector.PIXELS];
        byte[] second = new byte[first.length];
        for (int i = 0; i < first.length; i++) {
            first[i] = (byte) ((i & 1) == 0 ? 35 : 200);
            second[i] = (byte) ((i & 1) == 0 ? 200 : 35);
        }
        assertFalse(detector.add(first));
        assertFalse(detector.add(second));
        assertFalse(detector.add(second));
        assertFalse(detector.add(first));
        assertFalse(detector.add(first));
    }

    @Test public void decoderBlankResetsUnconfirmedMotion() {
        var detector = new BackgroundMotionDetector();
        assertFalse(detector.add(picture(80, false)));
        assertFalse(detector.add(picture(80, true)));
        assertFalse(detector.add(picture(0, false)));
        assertFalse(detector.add(picture(80, true)));
        assertFalse(detector.add(picture(80, true)));
    }
}
