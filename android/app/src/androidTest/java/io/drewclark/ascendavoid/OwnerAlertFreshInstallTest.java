package io.drewclark.ascendavoid;

import android.content.Context;
import android.content.pm.PackageManager;
import android.content.pm.ProviderInfo;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.firebase.FirebaseApp;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;
import static org.junit.Assume.*;

/** Run only on an isolated fresh test install; never clears an owner's enrollment. */
@RunWith(AndroidJUnit4.class)
public final class OwnerAlertFreshInstallTest {
    @Test public void ordinaryInstallationNeverInitializesFirebase() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assumeTrue("Needs a fresh isolated installation", OwnerAlertStorage.read(context) == null);
        OwnerAlertEngine.initializeOwned(context);
        assertTrue(FirebaseApp.getApps(context).isEmpty());
        assertFalse(OwnerAlertEngine.status(context).getBoolean("enabled"));
        assertFalse(OwnerAlertEngine.status(context).getBoolean("configured"));
        android.content.pm.ApplicationInfo app = context.getPackageManager().getApplicationInfo(context.getPackageName(), PackageManager.GET_META_DATA);
        assertFalse(app.metaData.getBoolean("firebase_messaging_auto_init_enabled", true));
        assertFalse(app.metaData.getBoolean("firebase_analytics_collection_enabled", true));
        ProviderInfo[] providers = context.getPackageManager().getPackageInfo(context.getPackageName(), PackageManager.GET_PROVIDERS).providers;
        if (providers != null) for (ProviderInfo provider : providers) assertNotEquals("com.google.firebase.provider.FirebaseInitProvider", provider.name);
    }
}
