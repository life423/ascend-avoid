package io.drewclark.ascendavoid;

import org.junit.Test;
import static org.junit.Assert.*;

public final class OwnerAlertPolicyTest {
    private static final String ORIGIN = "https://ascendavoid.com";

    @Test public void onlyMainFrameCanonicalOwnerPageCanUseBridge() {
        assertTrue(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, ORIGIN, ORIGIN + "/owner/", true));
        assertTrue(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, ORIGIN, ORIGIN + "/owner/?view=devices", true));
        assertFalse(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, ORIGIN, ORIGIN + "/owner/", false));
        assertFalse(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, "https://other.example", ORIGIN + "/owner/", true));
        assertFalse(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, ORIGIN, ORIGIN + "/", true));
        assertFalse(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, ORIGIN, ORIGIN + "/owner/../", true));
        assertFalse(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, ORIGIN, ORIGIN + "/%6fwner/", true));
        assertFalse(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, ORIGIN, "https://user@ascendavoid.com/owner/", true));
        assertFalse(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, ORIGIN, "https://ascendavoid.com:444/owner/", true));
        assertFalse(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, ORIGIN, "https://ascendavoid.com.evil.example/owner/", true));
        assertFalse(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, ORIGIN, "https://www.ascendavoid.com/owner/", true));
        assertFalse(OwnerAlertPolicy.trustedOwnerPage(ORIGIN, ORIGIN, null, true));
    }

    @Test public void notificationPayloadCannotChooseArbitraryUrl() {
        assertEquals(ORIGIN + "/?room=room_A-9", OwnerAlertPolicy.destination(ORIGIN, "human-joined", "room_A-9"));
        assertEquals(ORIGIN + "/owner/", OwnerAlertPolicy.destination(ORIGIN, "test", "https://evil.example"));
        for (String room : new String[] { "", "../owner/", "https://evil.example", "abc&owner=true", "abc#fragment", "abc%2fxyz", new String(new char[65]).replace('\0', 'a') }) {
            assertNull(OwnerAlertPolicy.destination(ORIGIN, "human-joined", room));
        }
        assertNull(OwnerAlertPolicy.destination(ORIGIN, "unknown", "room"));
        assertNull(OwnerAlertPolicy.destination(ORIGIN, null, "room"));
        assertNull(OwnerAlertPolicy.destination(ORIGIN, "human-joined", null));
    }

    @Test public void labelsAndNotificationTextAreBoundedPlainText() {
        assertEquals("Player name", OwnerAlertPolicy.text("  Player\nname  ", 20));
        assertEquals("<not-html>", OwnerAlertPolicy.text("<not-html>", 30));
        assertEquals("ABC", OwnerAlertPolicy.text("ABCDE", 3));
        assertEquals("", OwnerAlertPolicy.text(null, 3));
    }
}
