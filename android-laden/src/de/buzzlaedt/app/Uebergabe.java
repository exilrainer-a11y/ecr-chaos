package de.buzzlaedt.app;

import android.Manifest;
import android.app.Activity;
import android.app.KeyguardManager;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Brücke vom Bildschirm im Auto zum Handy. Auf einem gesperrten Handy öffnet sich Google Maps zwar, die Navigation
 * startet aber nicht. Deshalb kommt auf dem Handy zuerst die Entsperr-Abfrage, und erst danach öffnet sich das Ziel.
 * Auch die Frage nach dem Mikrofon für die Spracheingabe geht hier auf, denn im Auto kann man sie nicht beantworten.
 */
public class Uebergabe extends Activity {
    static final Uri MIKROFON = Uri.parse("buzzlaedt:mikrofon"); // statt einer Adresse: nach dem Mikrofon fragen
    private static final String MAPS = "com.google.android.apps.maps";
    private static final long GILT_MS = 15 * 60_000; // danach soll beim Entsperren keine alte Route mehr aufgehen
    private static final long HELL_MS = 60_000; // so lange geht der Bildschirm nicht von selbst aus
    private static final int GENUG = 4;
    private static Uebergabe letzte; // nur sie meldet sich im Auto, eine abgelöste schweigt

    private final long seit = SystemClock.elapsedRealtime();
    private final Handler uhr = new Handler(Looper.getMainLooper());
    private KeyguardManager sperre;
    private int versuche; // so oft hat die App seit dem Einschalten von selbst nach dem Entsperren gefragt
    private long verdeckt; // seit wann die Abfrage darüber liegt
    private boolean fertig;
    private boolean fragt; // die Antwort zum Mikrofon steht noch aus
    private boolean lauscht;
    private final Runnable weiter = new Runnable() {
        @Override
        public void run() {
            uhr.removeCallbacks(this);
            if (fertig) return;
            if (SystemClock.elapsedRealtime() - seit > GILT_MS) finishAndRemoveTask();
            else if (!sperre.isKeyguardLocked()) oeffne();
            else if (versuche < GENUG && hasWindowFocus()) {
                versuche++;
                frage();
                uhr.postDelayed(this, 1500); // Während das Handy aufwacht, geht die Abfrage manchmal unter: dann noch einmal
            }
        }
    };
    private final BroadcastReceiver entsperrt = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            weiter.run();
        }
    };

    @Override
    protected void onCreate(Bundle zustand) {
        super.onCreate(zustand);
        letzte = this;
        sperre = getSystemService(KeyguardManager.class);
        if (!sperre.isKeyguardLocked() && getSystemService(PowerManager.class).isInteractive()) {
            oeffne();
            return;
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        uhr.postDelayed(new Runnable() {
            @Override
            public void run() {
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        }, HELL_MS);
        setContentView(ansicht());
        registerReceiver(entsperrt, new IntentFilter(Intent.ACTION_USER_PRESENT), Context.RECEIVER_NOT_EXPORTED);
        lauscht = true;
        MainActivity.melde("gesperrt");
    }

    @Override
    protected void onResume() { // auch jedes Mal, wenn der Bildschirm wieder angeht
        super.onResume();
        versuche = 0;
        uhr.postDelayed(weiter, 1000);
    }

    @Override
    public void onWindowFocusChanged(boolean vorn) {
        super.onWindowFocusChanged(vorn);
        long jetzt = SystemClock.elapsedRealtime();
        if (!vorn) {
            verdeckt = jetzt;
            return;
        }
        if (versuche > 0 && jetzt - verdeckt > 1500) versuche = GENUG; // Abfrage weggewischt: nicht aufdrängen, dafür gibt es den Knopf
        uhr.removeCallbacks(weiter);
        uhr.postDelayed(weiter, 300);
    }

    @Override
    protected void onDestroy() {
        uhr.removeCallbacksAndMessages(null);
        if (lauscht) unregisterReceiver(entsperrt);
        if (letzte == this) {
            letzte = null;
            if (!fertig || fragt) MainActivity.melde("abgebrochen");
        }
        super.onDestroy();
    }

    /** Fragt nach Fingerabdruck, Gesicht oder PIN. Hält „Extend Unlock“ das Handy offen, geht es ohne Frage weiter. */
    private void frage() {
        sperre.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
            @Override
            public void onDismissSucceeded() {
                oeffne();
            }
        });
    }

    private void oeffne() {
        if (fertig || isFinishing()) return;
        fertig = true;
        if (MIKROFON.equals(getIntent().getData())) {
            fragt = true;
            MainActivity.melde("frage");
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, 1);
            return;
        }
        MainActivity.melde(oeffne(this, getIntent().getData()) ? "offen" : "fehlt");
        finishAndRemoveTask();
    }

    @Override
    public void onRequestPermissionsResult(int nr, String[] rechte, int[] antworten) {
        super.onRequestPermissionsResult(nr, rechte, antworten);
        fragt = false;
        MainActivity.melde(checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED ? "offen" : "nein");
        finishAndRemoveTask();
    }

    /** Öffnet die Adresse, eine Navigation immer in Google Maps. Hängt eine Erinnerung ans Vorheizen daran, läuft sie ab jetzt mit. */
    static boolean oeffne(Activity von, Uri link) {
        Uri ziel = Vorheizen.uebernimm(von, link);
        Intent i = new Intent(Intent.ACTION_VIEW, ziel).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (navigation(ziel)) try {
            von.startActivity(new Intent(i).setPackage(MAPS));
            return true;
        } catch (ActivityNotFoundException e) {
            // Google Maps fehlt oder ist abgeschaltet: dann im Browser
        }
        try {
            von.startActivity(i);
            return true;
        } catch (ActivityNotFoundException e) {
            return false;
        }
    }

    /** Startet der Link gleich die Führung? Der Fußweg zum WC zum Beispiel nicht. */
    static boolean navigation(Uri ziel) {
        return ziel != null && ziel.isHierarchical() && "www.google.com".equals(ziel.getHost()) && "navigate".equals(ziel.getQueryParameter("dir_action"));
    }

    /** Steht über dem Sperrbildschirm, solange das Handy gesperrt ist. */
    private View ansicht() {
        int p = Math.round(28 * getResources().getDisplayMetrics().density);
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        l.setPadding(p, p, p, p);
        l.setBackgroundColor(getColor(R.color.marke));
        l.addView(text("Entsperre dein Handy", 28));
        Uri ziel = getIntent().getData();
        l.addView(text(MIKROFON.equals(ziel) ? "Danach fragt es nach dem Mikrofon für die Spracheingabe im Auto."
                : navigation(ziel) ? "Danach startet Google Maps mit deiner Route." : "Danach öffnet sich die Seite.", 18));
        l.addView(knopf("Entsperren", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                frage();
            }
        }));
        l.addView(knopf("Abbrechen", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                finishAndRemoveTask();
            }
        }));
        return l;
    }

    private TextView text(String t, int groesse) {
        TextView v = new TextView(this);
        v.setText(t);
        v.setTextSize(groesse);
        v.setTextColor(0xffffffff);
        v.setGravity(Gravity.CENTER);
        v.setPadding(0, 0, 0, Math.round(20 * getResources().getDisplayMetrics().density));
        return v;
    }

    private Button knopf(String t, View.OnClickListener tun) {
        Button b = new Button(this);
        b.setText(t);
        b.setAllCaps(false);
        b.setTextSize(18);
        b.setOnClickListener(tun);
        return b;
    }
}
