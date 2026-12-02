package io.drewclark.ascendavoid;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.messaging.FirebaseMessaging;
import org.json.JSONObject;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/** Native enrollment is opt-in and is never initialized by an ordinary launch. */
final class OwnerAlertEngine {
    static final String CHANNEL = "owner-player-alerts";
    static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static long lastSessionRefresh;
    private static String lastSessionId = "";
    private OwnerAlertEngine() {}

    static boolean available(Context context) {
        return context.getResources().getBoolean(R.bool.ownerNativeAlertsAvailable);
    }

    static JSONObject credentials(JSONObject state) throws Exception {
        return new JSONObject().put("id", state.getString("id")).put("deviceSecret", state.getString("deviceSecret"));
    }

    static String permission(Context context) {
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return OwnerAlertStorage.permissionRequested(context) ? "denied" : "default";
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || !manager.areNotificationsEnabled()) return "denied";
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return "denied";
        }
        return "granted";
    }

    static JSONObject status(Context context) throws Exception {
        JSONObject state = available(context) ? OwnerAlertStorage.read(context) : null;
        return new JSONObject().put("enabled", state != null).put("id", state == null ? "" : state.optString("id"))
                .put("label", state == null ? "" : state.optString("label"))
                .put("permission", permission(context)).put("configured", state != null)
                .put("supported", available(context));
    }

    static JSONObject config(Context context, String adminCookie) throws Exception {
        if (!available(context)) throw new Exception("Native owner alerts are not configured for this app target.");
        JSONObject result = OwnerAlertHttp.request(context, "config", null, adminCookie).json;
        JSONObject options = result.optJSONObject("options");
        if (!result.optBoolean("configured") || options == null || !context.getPackageName().equals(options.optString("packageName"))
                || !options.optString("projectId").matches("[a-z][a-z0-9-]{4,61}[a-z0-9]")
                || !options.optString("applicationId").matches("1:[0-9]+:android:[a-fA-F0-9]+")
                || !options.optString("apiKey").matches("[A-Za-z0-9_-]{20,128}")
                || !options.optString("gcmSenderId").matches("[0-9]{6,24}")) {
            throw new Exception("Native owner alerts have not been configured on this server.");
        }
        return options;
    }

    private static synchronized FirebaseMessaging initialize(Context context, JSONObject options) throws Exception {
        FirebaseApp app;
        List<FirebaseApp> apps = FirebaseApp.getApps(context);
        if (apps.isEmpty()) {
            FirebaseOptions firebaseOptions = new FirebaseOptions.Builder().setProjectId(options.getString("projectId"))
                    .setApplicationId(options.getString("applicationId")).setApiKey(options.getString("apiKey"))
                    .setGcmSenderId(options.getString("gcmSenderId")).build();
            app = FirebaseApp.initializeApp(context.getApplicationContext(), firebaseOptions);
        } else {
            app = FirebaseApp.getInstance();
            if (!options.getString("applicationId").equals(app.getOptions().getApplicationId())
                    || !options.getString("projectId").equals(app.getOptions().getProjectId())) {
                throw new Exception("Owner notification project changed. Disable this device before enrolling again.");
            }
        }
        app.setDataCollectionDefaultEnabled(false);
        return FirebaseMessaging.getInstance();
    }

    /** Called from Application only when a protected, enabled enrollment exists. */
    static void initializeOwned(Context context) {
        JSONObject state = available(context) ? OwnerAlertStorage.read(context) : null;
        if (state == null) return;
        try {
            FirebaseMessaging messaging = initialize(context, state.getJSONObject("options"));
            messaging.setAutoInitEnabled(true);
            // Recover a token update that could not reach our server offline.
            messaging.getToken().addOnSuccessListener(token -> refreshToken(context, token));
        }
        catch (Exception ignored) { /* Keep the game playable; no credentials in diagnostics. */ }
    }

    static void enable(Context context, JSONObject options, String label, String adminCookie, Runnable done, java.util.function.Consumer<String> failure) {
        WORK.execute(() -> {
            boolean enrolled = false;
            FirebaseMessaging messaging = null;
            JSONObject registration = null;
            try {
                if (!"granted".equals(permission(context))) { MAIN.post(done); return; }
                messaging = initialize(context, options);
                // Manifest auto-init is false. Explicit getToken follows owner auth + consent.
                String token = Tasks.await(messaging.getToken(), 30, TimeUnit.SECONDS);
                String cleanLabel = OwnerAlertPolicy.text(label, 60);
                if (cleanLabel.isEmpty()) cleanLabel = "My Android game app";
                registration = OwnerAlertHttp.request(context, "register", new JSONObject().put("token", token).put("label", cleanLabel), adminCookie).json;
                JSONObject state = new JSONObject().put("enabled", true).put("id", registration.getString("id"))
                        .put("deviceSecret", registration.getString("deviceSecret")).put("label", registration.optString("label", cleanLabel))
                        .put("origin", context.getString(R.string.ownerMonitorOrigin)).put("options", options);
                if (!state.getString("id").matches("[a-f0-9]{64}") || !state.getString("deviceSecret").matches("[A-Za-z0-9_-]{43}")) throw new Exception();
                OwnerAlertStorage.save(context, state);
                enrolled = true;
                messaging.setAutoInitEnabled(true);
                OwnerAlertHttp.Result session = OwnerAlertHttp.request(context, "session", credentials(state), null);
                applyGameCookies(context, session.cookies, done);
            } catch (Exception ignored) {
                if (!enrolled) {
                    if (registration != null) {
                        try { OwnerAlertHttp.request(context, "revoke", credentials(registration), null); } catch (Exception unavailable) { /* Retry/removal is available in owner dashboard. */ }
                    }
                    stopLocal(context);
                }
                final boolean alreadyEnrolled = enrolled;
                MAIN.post(() -> failure.accept(alreadyEnrolled ? "Alerts are enabled, but owner gameplay identification could not refresh. Reopen the app before playing."
                        : "Could not enable native alerts. Sign in to player watch and try again."));
            }
        });
    }

    static void refreshSession(Context context, Runnable done) {
        JSONObject state = available(context) ? OwnerAlertStorage.read(context) : null;
        if (state == null) { MAIN.post(done); return; }
        WORK.execute(() -> {
            try {
                if (state.optString("id").equals(lastSessionId) && android.os.SystemClock.elapsedRealtime() - lastSessionRefresh < 30000) {
                    MAIN.post(done); return;
                }
                OwnerAlertHttp.Result result = OwnerAlertHttp.request(context, "session", credentials(state), null);
                lastSessionId = state.optString("id");
                lastSessionRefresh = android.os.SystemClock.elapsedRealtime();
                applyGameCookies(context, result.cookies, done);
            } catch (Exception error) {
                if (error instanceof OwnerAlertHttp.Failure && ((OwnerAlertHttp.Failure) error).status == 401) stopLocal(context);
                MAIN.post(done);
            }
        });
    }

    static void refreshToken(Context context, String token) {
        JSONObject state = available(context) ? OwnerAlertStorage.read(context) : null;
        if (state == null) return;
        WORK.execute(() -> {
            try { OwnerAlertHttp.request(context, "refresh", credentials(state).put("token", token), null); }
            catch (Exception error) {
                if (error instanceof OwnerAlertHttp.Failure && ((OwnerAlertHttp.Failure) error).status == 401) stopLocal(context);
            }
        });
    }

    static void disable(Context context, Runnable done, java.util.function.Consumer<String> failure) {
        JSONObject state = OwnerAlertStorage.read(context);
        WORK.execute(() -> {
            boolean removed = true;
            try { if (state != null) OwnerAlertHttp.request(context, "revoke", credentials(state), null); }
            catch (Exception error) { removed = error instanceof OwnerAlertHttp.Failure && ((OwnerAlertHttp.Failure) error).status == 401; }
            stopLocal(context);
            boolean success = removed;
            MAIN.post(() -> {
                if (success) done.run();
                else failure.accept("Alerts stopped on this device. Remove its remaining registration from player watch when online.");
            });
        });
    }

    private static void stopLocal(Context context) {
        OwnerAlertStorage.clear(context); // Service checks this before showing anything.
        lastSessionId = ""; lastSessionRefresh = 0;
        try {
            if (!FirebaseApp.getApps(context).isEmpty()) {
                FirebaseMessaging messaging = FirebaseMessaging.getInstance();
                messaging.setAutoInitEnabled(false);
                try { Tasks.await(messaging.deleteToken(), 10, TimeUnit.SECONDS); } catch (Exception ignored) { /* Local state already blocks display. */ }
                FirebaseApp.getInstance().delete();
            }
        } catch (Exception ignored) { /* No SDK exists on an ordinary installation. */ }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) manager.cancelAll();
        MAIN.post(() -> {
            CookieManager.getInstance().setCookie(context.getString(R.string.ownerMonitorOrigin), "ascend_owner_game=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict");
            CookieManager.getInstance().flush();
        });
    }

    private static void applyGameCookies(Context context, List<String> cookies, Runnable done) throws Exception {
        String gameCookie = null;
        for (String value : cookies) if (value.startsWith("ascend_owner_game=")) gameCookie = value;
        if (gameCookie == null) throw new Exception("Game identity cookie was unavailable.");
        String value = gameCookie;
        MAIN.post(() -> CookieManager.getInstance().setCookie(context.getString(R.string.ownerMonitorOrigin), value, accepted -> {
            CookieManager.getInstance().flush();
            done.run();
        }));
    }
}
