package de.buzzlaedt.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.RemoteException;
import android.provider.Settings;
import android.speech.RecognitionService;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;
import android.view.WindowManager;
import java.util.ArrayList;
import java.util.Collections;

/**
 * Nur in der Testfassung (build.sh mit TESTSEITE): stellt die Spracherkennung des Handys nach. Android prüft davor wie sonst
 * auch, ob die App gerade zuhören darf. Was sie „hört“, steht in der Systemeinstellung „testohr“: ein Satz, die Nummer eines
 * Fehlers oder „still“.
 */
public class Testohr extends RecognitionService {
    private final Handler uhr = new Handler(Looper.getMainLooper());

    /** Mit der Systemeinstellung „testohnefokus“ bekommt das Fenster zwar Tipps, aber nie den Fokus. */
    static void vorbereiten(Activity a) {
        if (Settings.Global.getInt(a.getContentResolver(), "testohnefokus", 0) == 1) a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
    }

    @Override
    protected void onStartListening(Intent absicht, final Callback c) {
        final String soll = String.valueOf(Settings.Global.getString(getContentResolver(), "testohr"));
        Log.i("Testohr", "hört auf " + absicht.getStringExtra(RecognizerIntent.EXTRA_LANGUAGE) + ", soll " + soll);
        sag(c, 0, "bereit", "");
        if ("still".equals(soll)) return;
        if (soll.matches("\\d+")) {
            sag(c, 1500, "fehler", soll);
            return;
        }
        int mitte = soll.lastIndexOf(' ', soll.length() / 2 + 1);
        sag(c, 700, "teil", mitte > 0 ? soll.substring(0, mitte) : soll);
        sag(c, 3500, "text", soll);
    }

    private void sag(final Callback c, long nach, final String was, final String wert) {
        uhr.postDelayed(new Runnable() {
            @Override
            public void run() {
                Bundle b = new Bundle();
                b.putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION, new ArrayList<String>(Collections.singletonList(wert)));
                try {
                    if ("bereit".equals(was)) c.readyForSpeech(b);
                    else if ("teil".equals(was)) {
                        c.rmsChanged(6);
                        c.partialResults(b);
                    } else if ("text".equals(was)) c.results(b);
                    else c.error(Integer.parseInt(wert));
                } catch (RemoteException e) {
                    Log.i("Testohr", "App ist weg");
                }
            }
        }, nach);
    }

    @Override
    protected void onCancel(Callback c) {
        uhr.removeCallbacksAndMessages(null);
        Log.i("Testohr", "abgebrochen");
    }

    @Override
    protected void onStopListening(Callback c) {
    }
}
