package com.sayandeep.bricked;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;

/**
 * Hears how an update went. Replacing an app always closes it, so once the new version is in place
 * this opens the game again. Android may refuse an app that isn't on screen; then a quiet
 * notification offers the same thing.
 */
public class UpdateReceiver extends BroadcastReceiver {
    static final String STATUS = "com.sayandeep.bricked.UPDATE_STATUS";
    private static final String PREFS = "updater", EXPECTED = "expectedAt", CHANNEL = "updates";
    private static final int NOTICE = 1;

    /** Remember that the player asked for this update, so only those reopen the game. */
    static void expect(Context c) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong(EXPECTED, System.currentTimeMillis()).commit();
    }

    static void clearNotice(Context c) { c.getSystemService(NotificationManager.class).cancel(NOTICE); }

    @Override
    public void onReceive(Context c, Intent i) {
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) { reopen(c); return; }
        if (!STATUS.equals(i.getAction())) return;
        int s = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (s == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent dialog = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (dialog == null || !UpdaterPlugin.confirm(dialog)) UpdaterPlugin.failed(true, "Nobody to ask");
        } else if (s != PackageInstaller.STATUS_SUCCESS) {
            UpdaterPlugin.failed(s == PackageInstaller.STATUS_FAILURE_ABORTED, i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
        }
    }

    private void reopen(Context c) {
        long at = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(EXPECTED, 0);
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(EXPECTED).apply();
        if (Math.abs(System.currentTimeMillis() - at) > 10 * 60 * 1000) return;
        Intent open = new Intent(c, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Updates", NotificationManager.IMPORTANCE_DEFAULT));
            b = new Notification.Builder(c, CHANNEL);
        } else b = new Notification.Builder(c);
        // MainActivity takes this away as soon as it is on screen.
        nm.notify(NOTICE, b.setSmallIcon(R.drawable.ic_stat_brick).setContentTitle("Bricked is up to date")
            .setContentText("Tap to carry on where you left off.").setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE)).build());
        try { c.startActivity(open); } catch (RuntimeException ignored) { /* the notification is there */ }
    }
}
