package io.drewclark.ascendavoid;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public final class OwnerAlertService extends FirebaseMessagingService {
    @Override public void handleIntent(Intent intent) {
        if (!OwnerAlertEngine.available(this) || OwnerAlertStorage.read(this) == null) return;
        // Do not let Firebase's automatic background renderer bypass our owner
        // state and permission checks. This protocol accepts data-only messages.
        if (intent.getExtras() != null) for (String key : intent.getExtras().keySet()) {
            if (key.startsWith("gcm.n.") || key.startsWith("gcm.notification.")) return;
        }
        super.handleIntent(intent);
    }

    @Override public void onNewToken(String token) {
        OwnerAlertEngine.refreshToken(this, token);
    }

    @Override public void onMessageReceived(RemoteMessage message) {
        if (!OwnerAlertEngine.available(this) || OwnerAlertStorage.read(this) == null
                || !"granted".equals(OwnerAlertEngine.permission(this))) return;
        Map<String, String> data = message.getData();
        String type = data.get("type");
        String origin = getString(R.string.ownerMonitorOrigin);
        String destination = OwnerAlertPolicy.destination(origin, type, data.get("roomId"));
        if (destination == null) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(OwnerAlertEngine.CHANNEL, "Private owner player alerts", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Only this explicitly authorized owner device receives player arrivals.");
            manager.createNotificationChannel(channel);
        }
        Intent launch = new Intent(this, LauncherActivity.class).setData(Uri.parse(destination))
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent intent = PendingIntent.getActivity(this, destination.hashCode(), launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, OwnerAlertEngine.CHANNEL) : new Notification.Builder(this);
        String title = OwnerAlertPolicy.text(data.get("title"), 120);
        String body = OwnerAlertPolicy.text(data.get("body"), 240);
        if (title.isEmpty()) title = "Ascend Avoid player watch";
        if (body.isEmpty()) body = "test".equals(type) ? "Your private game-app alerts are working." : "A player joined. Tap to open their arena.";
        if (OwnerAlertStorage.read(this) == null) return;
        manager.notify(destination.hashCode(), builder.setSmallIcon(R.drawable.ic_owner_alert).setContentTitle(title).setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body)).setContentIntent(intent).setAutoCancel(true)
                .setCategory(Notification.CATEGORY_SOCIAL).setVisibility(Notification.VISIBILITY_PRIVATE).build());
    }
}
