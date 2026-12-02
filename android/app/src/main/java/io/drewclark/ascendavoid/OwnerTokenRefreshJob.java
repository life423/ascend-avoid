package io.drewclark.ascendavoid;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.messaging.FirebaseMessaging;
import org.json.JSONObject;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** OS-owned retry survives process death/reboot; JobInfo contains no credentials. */
public final class OwnerTokenRefreshJob extends JobService {
    static final int JOB_ID = 681701;
    private AtomicBoolean stopped = new AtomicBoolean();

    static void schedule(Context context, boolean replace) {
        if (!OwnerAlertEngine.available(context) || OwnerAlertStorage.read(context) == null) return;
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler == null || (!replace && scheduler.getPendingJob(JOB_ID) != null)) return;
        JobInfo info = new JobInfo.Builder(JOB_ID, new ComponentName(context, OwnerTokenRefreshJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true)
                .setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build();
        scheduler.schedule(info);
    }

    static void cancel(Context context) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (scheduler != null) scheduler.cancel(JOB_ID);
    }

    private boolean stillOwned(JSONObject state) {
        JSONObject current = OwnerAlertStorage.read(this);
        return current != null && current.optString("id").equals(state.optString("id"))
                && current.optString("deviceSecret").equals(state.optString("deviceSecret"));
    }

    @Override public boolean onStartJob(JobParameters params) {
        JSONObject state = OwnerAlertEngine.available(this) ? OwnerAlertStorage.read(this) : null;
        if (state == null) return false;
        AtomicBoolean canceled = new AtomicBoolean();
        stopped = canceled;
        OwnerAlertEngine.WORK.execute(() -> {
            boolean retry = false;
            try {
                if (canceled.get() || !stillOwned(state)) return;
                String token = Tasks.await(FirebaseMessaging.getInstance().getToken(), 30, TimeUnit.SECONDS);
                if (canceled.get() || !stillOwned(state)) return;
                OwnerAlertHttp.request(this, "refresh", OwnerAlertEngine.credentials(state).put("token", token), null);
            } catch (Exception error) {
                boolean unauthorized = error instanceof OwnerAlertHttp.Failure && ((OwnerAlertHttp.Failure) error).status == 401;
                if (unauthorized && stillOwned(state)) OwnerAlertEngine.stopLocal(this);
                retry = !unauthorized && stillOwned(state);
            } finally {
                boolean reschedule = retry && !canceled.get();
                if (!canceled.get()) OwnerAlertEngine.MAIN.post(() -> jobFinished(params, reschedule));
            }
        });
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        stopped.set(true);
        return OwnerAlertStorage.read(this) != null;
    }
}
