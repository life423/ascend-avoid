package io.drewclark.ascendavoid;

import android.app.Application;

public final class OwnerAlertApplication extends Application {
    @Override public void onCreate() {
        super.onCreate();
        // FirebaseInitProvider is removed. No protected enrollment means no SDK.
        OwnerAlertEngine.initializeOwned(this);
    }
}
