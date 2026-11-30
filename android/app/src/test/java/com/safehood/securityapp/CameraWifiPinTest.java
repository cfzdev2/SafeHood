package com.safehood.securityapp;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public final class CameraWifiPinTest {
    private static final CameraWifiPin.Identity HOME =
            CameraWifiPin.Identity.from(7, "\"dom\"", "ba:00:00:00:00:07");

    @Test public void matchingWifiMayAcquireANewAndroidHandle() {
        var pin = new CameraWifiPin<>(1L);
        assertTrue(pin.attach(1L, HOME));
        pin.lost(1L);
        assertNull(pin.bound());
        assertTrue(pin.attach(8L, CameraWifiPin.Identity.from(7, "\"dom\"", "BA:00:00:00:00:07")));
        pin.lost(1L); // A callback for the old association must not detach the new one.
        assertTrue(pin.isBound(8L));
    }

    @Test public void redactedOrDifferentWifiDoesNotResumeOldCredentials() {
        var pin = new CameraWifiPin<>(1L);
        assertTrue(pin.attach(1L, HOME));
        pin.lost(1L);
        assertNull(CameraWifiPin.Identity.from(7, "\"dom\"", "02:00:00:00:00:00"));
        assertFalse(pin.attach(2L, null));
        assertFalse(pin.attach(1L, null)); // A lost handle alone isn't proof either.
        assertFalse(pin.attach(2L, CameraWifiPin.Identity.from(7, "\"dom\"", "ba:00:00:00:00:08")));
        assertFalse(pin.attach(2L, CameraWifiPin.Identity.from(8, "\"dom\"", "ba:00:00:00:00:07")));
        assertFalse(pin.attach(2L, CameraWifiPin.Identity.from(7, "\"inne\"", "ba:00:00:00:00:07")));
        assertNull(pin.bound());
    }

    @Test public void unavailableIdentityOnlyAllowsTheOriginalConnectionUntilItIsLost() {
        var pin = new CameraWifiPin<>(1L);
        assertTrue(pin.attach(1L, null));
        assertFalse(pin.attach(2L, HOME));
        pin.lost(1L);
        assertFalse(pin.attach(2L, HOME));
    }
}
