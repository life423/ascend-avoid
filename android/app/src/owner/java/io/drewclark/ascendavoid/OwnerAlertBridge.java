package io.drewclark.ascendavoid;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.CookieManager;
import android.webkit.WebView;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import org.json.JSONObject;
import java.util.Collections;

/** The bridge cannot be used by iframes, aliases, external pages or game pages. */
final class OwnerAlertBridge {
    static final int PERMISSION_REQUEST = 6817;
    private final Activity activity;
    private final WebView web;
    private final String origin;
    private boolean busy;
    private JSONObject pendingOptions;
    private String pendingCookie;
    private String pendingLabel;
    private String pendingId;
    private JavaScriptReplyProxy pendingReply;

    OwnerAlertBridge(Activity activity, WebView web) {
        this.activity = activity; this.web = web;
        origin = activity.getString(R.string.ownerMonitorOrigin);
        if (OwnerAlertEngine.available(activity) && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "AscendOwnerNative", Collections.singleton(origin),
                    (view, message, source, mainFrame, proxy) -> {
                if (!OwnerAlertPolicy.trustedOwnerPage(origin, source.toString(), view.getUrl(), mainFrame)) return;
                if (message.getType() != WebMessageCompat.TYPE_STRING) return;
                String raw = message.getData();
                if (raw == null || raw.length() > 2048) return;
                String parsedId = "";
                try {
                    JSONObject request = new JSONObject(raw);
                    parsedId = request.optString("requestId");
                    final String requestId = parsedId;
                    if (!requestId.matches("[A-Za-z0-9_-]{1,80}")) return;
                    String action = request.optString("type");
                    if ("status".equals(action)) { respond(proxy, requestId, null); return; }
                    if (busy) { respond(proxy, requestId, "Another owner notification action is still running."); return; }
                    if ("enable".equals(action)) enable(proxy, requestId, OwnerAlertPolicy.text(request.optString("label"), 60));
                    else if ("disable".equals(action)) {
                        busy = true;
                        OwnerAlertEngine.disable(activity, () -> finish(proxy, requestId, null), error -> finish(proxy, requestId, error));
                    } else if ("settings".equals(action)) settings(proxy, requestId);
                    else respond(proxy, requestId, "Unknown owner notification action.");
                } catch (Exception ignored) { if (!parsedId.isEmpty()) respond(proxy, parsedId, "Could not read the owner notification request."); }
            });
        }
    }

    private void enable(JavaScriptReplyProxy proxy, String requestId, String label) {
        busy = true;
        // HttpOnly cookies stay native; only this authenticated config request
        // can lead to permission/initialization. Never trust a JS owner boolean.
        String cookie = CookieManager.getInstance().getCookie(origin);
        OwnerAlertEngine.WORK.execute(() -> {
            try {
                JSONObject options = OwnerAlertEngine.config(activity, cookie);
                OwnerAlertEngine.MAIN.post(() -> {
                    if (!currentOwnerPage()) { finish(proxy, requestId, "Open player watch to enable alerts."); return; }
                    if (Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        pendingOptions = options; pendingCookie = cookie; pendingLabel = label; pendingId = requestId; pendingReply = proxy;
                        OwnerAlertStorage.markPermissionRequested(activity);
                        activity.requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, PERMISSION_REQUEST);
                    } else if (!"granted".equals(OwnerAlertEngine.permission(activity))) finish(proxy, requestId, null);
                    else enroll(proxy, requestId, options, cookie, label);
                });
            } catch (Exception ignored) { OwnerAlertEngine.MAIN.post(() -> finish(proxy, requestId, "Sign in to player watch. Native owner alerts must also be configured on the server.")); }
        });
    }

    private void enroll(JavaScriptReplyProxy proxy, String requestId, JSONObject options, String cookie, String label) {
        OwnerAlertEngine.enable(activity, options, label, cookie, () -> finish(proxy, requestId, null), error -> finish(proxy, requestId, error));
    }

    void permissionResult(int requestCode, int[] grants) {
        if (requestCode != PERMISSION_REQUEST || pendingReply == null) return;
        JavaScriptReplyProxy proxy = pendingReply; String id = pendingId;
        JSONObject options = pendingOptions; String cookie = pendingCookie; String label = pendingLabel;
        pendingOptions = null; pendingCookie = null; pendingLabel = null; pendingId = null; pendingReply = null;
        if (grants.length == 0 || grants[0] != PackageManager.PERMISSION_GRANTED || !currentOwnerPage()) finish(proxy, id, null);
        else enroll(proxy, id, options, cookie, label);
    }

    private void settings(JavaScriptReplyProxy proxy, String id) {
        busy = true;
        String cookie = CookieManager.getInstance().getCookie(origin);
        OwnerAlertEngine.WORK.execute(() -> {
            try {
                OwnerAlertEngine.config(activity, cookie);
                OwnerAlertEngine.MAIN.post(() -> {
                    if (currentOwnerPage()) {
                        try {
                            Intent settings = Build.VERSION.SDK_INT >= 26
                                    ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName())
                                    : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + activity.getPackageName()));
                            activity.startActivity(settings);
                        }
                        catch (Exception ignored) { finish(proxy, id, "Open Android Settings to change this app's notification permission."); return; }
                    }
                    finish(proxy, id, null);
                });
            } catch (Exception ignored) { OwnerAlertEngine.MAIN.post(() -> finish(proxy, id, "Sign in to player watch to manage owner notification settings.")); }
        });
    }

    private boolean currentOwnerPage() {
        return !activity.isFinishing() && !activity.isDestroyed() && OwnerAlertPolicy.trustedOwnerPage(origin, origin, web.getUrl(), true);
    }

    private void finish(JavaScriptReplyProxy proxy, String requestId, String error) { busy = false; respond(proxy, requestId, error); }

    private void respond(JavaScriptReplyProxy proxy, String requestId, String error) {
        if (!currentOwnerPage()) return;
        try {
            JSONObject reply = new JSONObject().put("requestId", requestId).put("ok", error == null).put("result", OwnerAlertEngine.status(activity));
            if (error != null) reply.put("error", error);
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) proxy.postMessage(reply.toString());
        } catch (Exception ignored) { /* The page can close during an async request. */ }
    }
}
