package io.drewclark.ascendavoid;

import java.net.URI;

/** Pure validation shared by the WebView bridge and notification destinations. */
final class OwnerAlertPolicy {
    private OwnerAlertPolicy() {}

    static boolean trustedOwnerPage(String origin, String source, String current, boolean mainFrame) {
        if (!mainFrame || origin == null || !origin.equals(source) || current == null) return false;
        try {
            URI url = new URI(current);
            return "https".equals(url.getScheme()) && url.getRawUserInfo() == null
                    && url.getPort() == -1 && ("https://" + url.getRawAuthority()).equals(origin)
                    && "/owner/".equals(url.getRawPath());
        } catch (Exception ignored) { return false; }
    }

    static boolean validRoom(String room) {
        return room != null && room.matches("[A-Za-z0-9_-]{1,64}");
    }

    static String destination(String origin, String type, String room) {
        if ("test".equals(type)) return origin + "/owner/";
        if ("human-joined".equals(type) && validRoom(room)) return origin + "/?room=" + room;
        return null;
    }

    static String text(String value, int limit) {
        String clean = value == null ? "" : value.replaceAll("[\\p{Cntrl}]", " ").trim();
        return clean.length() > limit ? clean.substring(0, limit) : clean;
    }
}
