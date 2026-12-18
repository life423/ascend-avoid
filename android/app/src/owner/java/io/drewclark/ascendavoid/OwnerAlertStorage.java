package io.drewclark.ascendavoid;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Private owner enrollment; the wrapping key never leaves AndroidKeyStore. */
@android.annotation.SuppressLint("ApplySharedPref") // Privacy state must reach disk before acknowledging enable/disable.
final class OwnerAlertStorage {
    private static final String ALIAS = "ascend-owner-alerts-v1";
    private static final String PREFS = "owner-alert-secure";
    private OwnerAlertStorage() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true).build());
        return generator.generateKey();
    }

    static synchronized JSONObject read(Context context) {
        try {
            if (prefs(context).getBoolean("blocked", false)) return null;
            String value = prefs(context).getString("enrollment", null);
            if (value == null || value.length() > 32768) return null;
            JSONObject envelope = new JSONObject(value);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(envelope.getString("iv"), Base64.NO_WRAP)));
            cipher.updateAAD(context.getPackageName().getBytes(StandardCharsets.UTF_8));
            JSONObject data = new JSONObject(new String(cipher.doFinal(Base64.decode(envelope.getString("data"), Base64.NO_WRAP)), StandardCharsets.UTF_8));
            if (!data.optBoolean("enabled") || !data.optString("id").matches("[a-f0-9]{64}")
                    || !data.optString("deviceSecret").matches("[A-Za-z0-9_-]{43}")
                    || !context.getString(R.string.ownerMonitorOrigin).equals(data.optString("origin"))
                    || !context.getPackageName().equals(data.getJSONObject("options").optString("packageName"))) return null;
            return data;
        } catch (Exception ignored) { return null; } // Restored/invalidated keys fail closed.
    }

    static synchronized void save(Context context, JSONObject data) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        cipher.updateAAD(context.getPackageName().getBytes(StandardCharsets.UTF_8));
        byte[] encrypted = cipher.doFinal(data.toString().getBytes(StandardCharsets.UTF_8));
        JSONObject envelope = new JSONObject().put("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                .put("data", Base64.encodeToString(encrypted, Base64.NO_WRAP));
        if (!prefs(context).edit().putString("enrollment", envelope.toString()).putBoolean("blocked", false).commit()) throw new Exception("Could not save private device enrollment.");
    }

    static synchronized void clear(Context context) {
        prefs(context).edit().remove("enrollment").commit();
        // Invalidating the wrapping key also fails closed if a preference write
        // could not reach disk or an old backup is restored later.
        try { KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null); store.deleteEntry(ALIAS); }
        catch (Exception ignored) { /* Clearing the in-memory/private preference remains immediate. */ }
    }

    /** One small, durable privacy write precedes any queued/network cleanup. */
    static synchronized void blockLocally(Context context) {
        prefs(context).edit().putBoolean("blocked", true).commit();
    }

    static boolean permissionRequested(Context context) { return prefs(context).getBoolean("permissionRequested", false); }
    static void markPermissionRequested(Context context) { prefs(context).edit().putBoolean("permissionRequested", true).apply(); }
}
