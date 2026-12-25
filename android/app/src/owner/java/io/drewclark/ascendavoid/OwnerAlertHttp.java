package io.drewclark.ascendavoid;

import android.content.Context;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;

/** Fixed-origin HTTPS only. Tokens, cookies, bodies and failures are never logged. */
final class OwnerAlertHttp {
    static final class Result {
        final JSONObject json;
        final List<String> cookies;
        Result(JSONObject json, List<String> cookies) { this.json = json; this.cookies = cookies; }
    }
    static final class Failure extends Exception {
        final int status;
        Failure(int status) { super("Owner notification request could not be completed."); this.status = status; }
    }
    private OwnerAlertHttp() {}

    static Result request(Context context, String action, JSONObject body, String adminCookie) throws Exception {
        if (!action.matches("config|register|refresh|session|revoke")) throw new Failure(400);
        String origin = context.getString(R.string.ownerMonitorOrigin);
        HttpURLConnection connection = (HttpURLConnection) new URL(origin + "/owner/api/native/" + action).openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(15000);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("Origin", origin);
        if (adminCookie != null && !adminCookie.isEmpty()) connection.setRequestProperty("Cookie", adminCookie);
        try {
            connection.setRequestMethod(body == null ? "GET" : "POST");
            if (body != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(bytes.length);
                try (java.io.OutputStream output = connection.getOutputStream()) { output.write(bytes); }
            }
            int status = connection.getResponseCode();
            if (status != 200) throw new Failure(status);
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            try (InputStream input = connection.getInputStream()) {
                byte[] buffer = new byte[4096]; int count;
                while ((count = input.read(buffer)) != -1) {
                    if (output.size() + count > 65536) throw new Failure(502);
                    output.write(buffer, 0, count);
                }
            }
            List<String> cookies = connection.getHeaderFields().entrySet().stream()
                    .filter(entry -> "Set-Cookie".equalsIgnoreCase(entry.getKey())).map(java.util.Map.Entry::getValue)
                    .findFirst().orElse(Collections.emptyList());
            return new Result(new JSONObject(output.toString("UTF-8")), cookies);
        } finally { connection.disconnect(); }
    }
}
