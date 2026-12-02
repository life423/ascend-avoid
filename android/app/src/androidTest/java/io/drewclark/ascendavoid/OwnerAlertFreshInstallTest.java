package io.drewclark.ascendavoid;

import android.content.Context;
import android.app.Activity;
import android.app.job.JobScheduler;
import android.content.Intent;
import android.net.Uri;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.content.pm.PackageManager;
import android.content.pm.ProviderInfo;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.firebase.FirebaseApp;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.json.JSONObject;
import org.json.JSONTokener;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;
import static org.junit.Assume.*;

/** Run only on an isolated fresh test install; never clears an owner's enrollment. */
@RunWith(AndroidJUnit4.class)
public final class OwnerAlertFreshInstallTest {
    @Test public void ordinaryInstallationNeverInitializesFirebase() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assumeTrue("Needs a fresh isolated installation", OwnerAlertStorage.read(context) == null);
        OwnerAlertEngine.initializeOwned(context);
        OwnerTokenRefreshJob.schedule(context, true);
        assertNull(context.getSystemService(JobScheduler.class).getPendingJob(OwnerTokenRefreshJob.JOB_ID));
        assertTrue(FirebaseApp.getApps(context).isEmpty());
        assertFalse(OwnerAlertEngine.status(context).getBoolean("enabled"));
        assertFalse(OwnerAlertEngine.status(context).getBoolean("configured"));
        android.content.pm.ApplicationInfo app = context.getPackageManager().getApplicationInfo(context.getPackageName(), PackageManager.GET_META_DATA);
        assertFalse(app.metaData.getBoolean("firebase_messaging_auto_init_enabled", true));
        assertFalse(app.metaData.getBoolean("firebase_analytics_collection_enabled", true));
        ProviderInfo[] providers = context.getPackageManager().getPackageInfo(context.getPackageName(), PackageManager.GET_PROVIDERS).providers;
        if (providers != null) for (ProviderInfo provider : providers) assertNotEquals("com.google.firebase.provider.FirebaseInitProvider", provider.name);
    }

    @Test public void actualOwnerPageBridgeReportsSafeStateAndGamePageCannotInvokeIt() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assumeTrue("Needs a fresh isolated installation", OwnerAlertStorage.read(context) == null);
        assumeTrue("Production native bridge target", OwnerAlertEngine.available(context));
        String origin = context.getString(R.string.ownerMonitorOrigin);
        Intent intent = new Intent(context, LauncherActivity.class).setData(Uri.parse(origin + "/owner/"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        Activity activity = InstrumentationRegistry.getInstrumentation().startActivitySync(intent);
        try {
            WebView web = findWeb(activity.findViewById(android.R.id.content));
            assertNotNull(web);
            long deadline = System.currentTimeMillis() + 30000;
            while (System.currentTimeMillis() < deadline && !"true".equals(js(web, "location.pathname==='/owner/' && document.readyState==='complete' && !!window.AscendOwnerNative"))) Thread.sleep(200);
            assertEquals("true", js(web, "location.pathname==='/owner/' && !!window.AscendOwnerNative"));
            js(web, "window.__nativeGuard=null;AscendOwnerNative.onmessage=e=>{window.__nativeGuard=JSON.parse(e.data)};AscendOwnerNative.postMessage(JSON.stringify({requestId:'guard',type:'status'}));true");
            String reply = "null";
            for (int attempt=0; attempt<50 && "null".equals(reply); attempt++) { Thread.sleep(100); reply=js(web, "window.__nativeGuard ? JSON.stringify(window.__nativeGuard) : null"); }
            JSONObject value = new JSONObject((String)new JSONTokener(reply).nextValue());
            assertEquals("guard", value.getString("requestId"));
            assertTrue(value.getBoolean("ok"));
            assertFalse(value.getJSONObject("result").getBoolean("enabled"));
            assertFalse(value.toString().contains("deviceSecret"));
            assertFalse(value.toString().contains("token"));
            InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> web.loadUrl(origin + "/"));
            deadline = System.currentTimeMillis() + 30000;
            while (System.currentTimeMillis() < deadline && !"true".equals(js(web, "location.pathname==='/' && document.readyState==='complete' && !!window.AscendOwnerNative"))) Thread.sleep(200);
            assertEquals("true", js(web, "location.pathname==='/' && !!window.AscendOwnerNative"));
            js(web, "window.__nativeGuard=null;AscendOwnerNative.onmessage=e=>{window.__nativeGuard=JSON.parse(e.data)};AscendOwnerNative.postMessage(JSON.stringify({requestId:'game',type:'status'}));true");
            Thread.sleep(500);
            assertEquals("null", js(web, "window.__nativeGuard"));
            assertTrue(FirebaseApp.getApps(context).isEmpty());
            assertNull(context.getSystemService(JobScheduler.class).getPendingJob(OwnerTokenRefreshJob.JOB_ID));
        } finally { InstrumentationRegistry.getInstrumentation().runOnMainSync(activity::finish); }
    }

    private static WebView findWeb(View view) {
        if (view instanceof WebView) return (WebView)view;
        if (view instanceof ViewGroup) for (int i=0;i<((ViewGroup)view).getChildCount();i++) {
            WebView found=findWeb(((ViewGroup)view).getChildAt(i)); if(found!=null)return found;
        }
        return null;
    }

    private static String js(WebView web, String script) throws Exception {
        CountDownLatch completed = new CountDownLatch(1);
        AtomicReference<String> value = new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> web.evaluateJavascript(script, result -> { value.set(result); completed.countDown(); }));
        assertTrue("WebView script callback", completed.await(10, TimeUnit.SECONDS));
        return value.get();
    }
}
