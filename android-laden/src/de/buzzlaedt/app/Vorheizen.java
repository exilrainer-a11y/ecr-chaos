package de.buzzlaedt.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.location.LocationRequest;
import android.net.Uri;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Sagt unterwegs Bescheid, wann die Batterie vorgeheizt werden soll. Wo und wann das ist, hat die Webseite ausgerechnet
 * und an den Link zu Google Maps gehängt (ansageAnhang in app.js). Solange eine Erinnerung aussteht, läuft dieser Dienst sichtbar
 * mit, sonst dürfte er weder den Standort lesen noch sprechen. Der Standort bleibt auf dem Handy.
 */
public class Vorheizen extends Service implements LocationListener, Ansage.Zuhoerer {
    private static final String TEIL = "vorheizen=";
    private static final String PLAN = "plan";
    private static final String LOS = "los";
    private static final int LAEUFT = 1;
    private static final int JETZT = 2;
    private static final int SOFORT_M = 10_000_000; // weiter ist nichts entfernt: Erinnerung gleich nach dem Losfahren
    private static final long RUHE_MS = 20_000; // Zuerst redet Google Maps
    private static final long TAKT_MS = 10_000;
    private static final long ORT_GILT_MS = 10 * 60_000;
    private static final long GEDULD_MS = 5 * 60_000; // so lange wartet die Ansage zum Beispiel auf das Ende eines Telefonats
    private static final long STEHT_MS = 30 * 60_000; // so lange bleibt die Mitteilung stehen
    private static final int LOS_M = 300; // so weit weg vom ersten Standort ist die Fahrt losgegangen
    private static final long WARTET_MS = 2 * 60 * 60_000; // so lange darf es bis dahin dauern

    private final Handler uhr = new Handler(Looper.getMainLooper());
    private final List<Halt> halte = new ArrayList<>();
    private String text;
    private long seit;
    private boolean los; // Vom Handy aus zeigt Google Maps erst die Übersicht, da kann es noch dauern
    private Location anfang;
    private Location ort;
    private Ansage ansage;
    private final Runnable takt = new Runnable() {
        @Override
        public void run() {
            pruefe();
        }
    };

    /** Eine Säule, vor der geheizt werden soll. */
    private static class Halt {
        private final Location saeule = new Location("Ladeplan");
        private final double nah; // fällig, sobald die Säule höchstens so viele Meter entfernt ist (Luftlinie)
        private final long ab; // frühestens, ab dem Start gerechnet. Geplant ist es doppelt so spät
        private final long bis;

        Halt(JSONObject o) throws JSONException {
            saeule.setLatitude(o.getDouble("lat"));
            saeule.setLongitude(o.getDouble("lon"));
            nah = o.getDouble("m");
            ab = o.getLong("ab") * 60_000;
            bis = o.getLong("bis") * 60_000;
        }

        boolean faellig(long um, boolean los, Location ort) {
            if (um < Math.max(ab, RUHE_MS)) return false;
            if (nah >= SOFORT_M) return los;
            if (ort == null || ort.getElapsedRealtimeAgeMillis() > ORT_GILT_MS) return um >= 2 * ab; // ohne Standort zählt die geplante Zeit
            return ort.distanceTo(saeule) <= nah;
        }
    }

    /**
     * Gibt die Adresse ohne den Anhang der Webseite zurück, denn Google Maps geht er nichts an. Kommt sie aus dem Ladeplan
     * oder startet sie gleich die Führung, gelten ab jetzt nur noch deren Erinnerungen. Ein leerer Anhang heißt: keine.
     */
    static Uri uebernimm(Context c, Uri ziel) {
        String plan = anhang(ziel);
        Uri rein = ohne(ziel);
        boolean gleich = Uebergabe.navigation(rein);
        if (plan == null && !gleich) return rein;
        Intent dienst = new Intent(c, Vorheizen.class);
        if (braucht(ziel) && c.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) try {
            c.startService(dienst.putExtra(PLAN, plan).putExtra(LOS, gleich));
            return rein;
        } catch (IllegalStateException e) {
            // Die App ist gerade nicht zu sehen: dann ohne Erinnerung
        }
        c.stopService(dienst);
        return rein;
    }

    /** Was die Webseite an einen Link aus dem Ladeplan gehängt hat, sonst null. */
    private static String anhang(Uri ziel) {
        String f = ziel.isHierarchical() ? ziel.getFragment() : null;
        return f != null && f.startsWith(TEIL) ? f.substring(TEIL.length()) : null;
    }

    static Uri ohne(Uri ziel) {
        return anhang(ziel) == null ? ziel : ziel.buildUpon().fragment(null).build();
    }

    /** Gehört zu dem Link eine Erinnerung? */
    static boolean braucht(Uri ziel) {
        String plan = anhang(ziel);
        return plan != null && !plan.isEmpty();
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    @Override
    public int onStartCommand(Intent i, int flags, int nr) {
        String plan = i == null ? null : i.getStringExtra(PLAN); // ohne Plan: „Beenden“ in der Mitteilung
        if (!lies(plan) || !zeige()) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ansage != null) ansage.still();
        ansage = null;
        seit = SystemClock.elapsedRealtime();
        los = i.getBooleanExtra(LOS, false);
        anfang = null;
        getSystemService(NotificationManager.class).cancel(JETZT);
        pruefe();
        return START_NOT_STICKY;
    }

    private boolean lies(String plan) {
        halte.clear();
        if (plan == null) return false;
        try {
            JSONObject o = new JSONObject(plan);
            text = o.getString("text");
            JSONArray l = o.getJSONArray("stopps");
            for (int k = 0; k < l.length(); k++) halte.add(new Halt(l.getJSONObject(k)));
        } catch (JSONException e) {
            halte.clear();
        }
        return !halte.isEmpty();
    }

    /** Zeigt die dauerhafte Mitteilung und fragt ab jetzt nach dem Standort. */
    private boolean zeige() {
        NotificationManager m = getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel("laeuft", "Erinnerung läuft", NotificationManager.IMPORTANCE_LOW));
        NotificationChannel laut = new NotificationChannel("jetzt", "Jetzt vorheizen", NotificationManager.IMPORTANCE_HIGH);
        laut.setSound(null, null); // die Ansage kommt ja gesprochen
        laut.enableVibration(true);
        m.createNotificationChannel(laut);
        PendingIntent schluss = PendingIntent.getService(this, 0, new Intent(this, Vorheizen.class), PendingIntent.FLAG_IMMUTABLE);
        Notification n = mitteilung("laeuft", "Erinnerung ans Vorheizen", "Dein Handy sagt dir unterwegs, wann du die Batterie vorheizen sollst.")
                .setOngoing(true).setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
                .addAction(new Notification.Action.Builder(null, "Beenden", schluss).build()).build();
        try {
            startForeground(LAEUFT, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            LocationManager orte = getSystemService(LocationManager.class);
            orte.removeUpdates(this);
            orte.requestLocationUpdates(orte.hasProvider(LocationManager.FUSED_PROVIDER) ? LocationManager.FUSED_PROVIDER : LocationManager.GPS_PROVIDER,
                    new LocationRequest.Builder(TAKT_MS).setQuality(LocationRequest.QUALITY_HIGH_ACCURACY).build(), getMainExecutor(), this);
            return true;
        } catch (IllegalArgumentException | IllegalStateException | SecurityException e) { // Standort inzwischen verboten oder gar nicht vorhanden
            return false;
        }
    }

    private Notification.Builder mitteilung(String art, String titel, String inhalt) {
        return new Notification.Builder(this, art).setSmallIcon(R.drawable.hinweis).setColor(getColor(R.color.marke)).setContentTitle(titel).setContentText(inhalt)
                .setStyle(new Notification.BigTextStyle().bigText(inhalt)).setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE));
    }

    @Override
    public void onLocationChanged(Location neu) {
        ort = neu;
        if (anfang == null) anfang = neu;
        else if (neu.distanceTo(anfang) > LOS_M + anfang.getAccuracy() + neu.getAccuracy()) los = true;
        pruefe();
    }

    /** Sagt an, was fällig ist, und hört auf, wenn nichts mehr aussteht. */
    private void pruefe() {
        uhr.removeCallbacks(takt);
        long um = SystemClock.elapsedRealtime() - seit;
        if (!los && um > WARTET_MS) halte.clear();
        boolean jetzt = false;
        for (Iterator<Halt> i = halte.iterator(); i.hasNext();) {
            Halt h = i.next();
            boolean faellig = h.faellig(um, los, ort);
            if (faellig || um > h.bis) i.remove();
            jetzt |= faellig;
        }
        if (jetzt && ansage == null) sagAn();
        if (ansage == null && halte.isEmpty()) stopSelf();
        else uhr.postDelayed(takt, TAKT_MS);
    }

    private void sagAn() {
        int punkt = text.indexOf(". ");
        String titel = punkt < 0 ? "Buzz lädt" : text.substring(0, punkt), rest = punkt < 0 ? text : text.substring(punkt + 2);
        getSystemService(NotificationManager.class).notify(JETZT, mitteilung("jetzt", titel, rest).setCategory(Notification.CATEGORY_REMINDER)
                .setAutoCancel(true).setTimeoutAfter(STEHT_MS).build());
        ansage = new Ansage(this, text, GEDULD_MS, this);
    }

    @Override
    public void stand(Ansage wer, String stand) {
        if (wer != ansage || "laeuft".equals(stand)) return;
        ansage = null;
        pruefe();
    }

    @Override
    public void onDestroy() {
        uhr.removeCallbacksAndMessages(null);
        getSystemService(LocationManager.class).removeUpdates(this);
        if (ansage != null) ansage.still();
        super.onDestroy();
    }
}
