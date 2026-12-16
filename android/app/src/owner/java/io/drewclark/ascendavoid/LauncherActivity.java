package io.drewclark.ascendavoid;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/** Private direct-install entry point. Preserve the existing launcher component. */
public final class LauncherActivity extends GameActivity {
    private OwnerAlertBridge ownerAlerts;

    @Override protected void startGame(Bundle state) {
        ownerAlerts = new OwnerAlertBridge(this, game);
        OwnerAlertEngine.refreshSession(this, () -> {
            if (!isFinishing() && !isDestroyed()) super.startGame(state);
        });
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        Uri url = intent.getData();
        if (isGameUrl(url)) OwnerAlertEngine.refreshSession(this, () -> {
            if (!isFinishing() && !isDestroyed()) game.loadUrl(url.toString());
        });
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (ownerAlerts != null) ownerAlerts.permissionResult(requestCode, grantResults);
    }

    @Override protected void onResume() {
        super.onResume();
        OwnerAlertEngine.refreshSession(this, () -> {});
    }
}
