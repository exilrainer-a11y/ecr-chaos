package de.buzzlaedt.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.AudioFormat;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.os.RemoteException;
import android.provider.Settings;
import android.speech.RecognitionService;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;
import android.view.WindowManager;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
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

    /**
     * Ersetzt in der Testfassung den Auftrag an die echte Spracherkennung. Steht in der Systemeinstellung „testmodell“ ein
     * Sprachmodell, gilt dieses, und der Ton kommt ohne Umweg über das simulierte Mikrofon vom Rechner (16 kHz, einkanalig).
     */
    static class Frage extends Intent {
        private final String modell;

        Frage(Context c) {
            super(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            modell = Settings.Global.getString(c.getContentResolver(), "testmodell");
            if (modell == null) return;
            try {
                ParcelFileDescriptor[] rohr = ParcelFileDescriptor.createPipe();
                putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, rohr[0]);
                putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1);
                putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT);
                putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, 16000);
                sprich(rohr[1]);
            } catch (IOException e) {
                Log.i("Testohr", "Ton: " + e);
            }
        }

        private static void sprich(final ParcelFileDescriptor hinein) {
            new Thread() {
                @Override
                public void run() {
                    byte[] stueck = new byte[3200]; // 0,1 Sekunden
                    try (InputStream von = new URL("http://localhost:8000/satz").openStream();
                            OutputStream nach = new ParcelFileDescriptor.AutoCloseOutputStream(hinein)) {
                        for (int n; (n = von.read(stueck)) > 0; Thread.sleep(n / 32)) nach.write(stueck, 0, n);
                    } catch (IOException | InterruptedException e) { // Wer genug gehört hat, macht zu
                        Log.i("Testohr", "Ton: " + e);
                    }
                }
            }.start();
        }

        @Override
        public Intent putExtra(String name, String wert) {
            return super.putExtra(name, modell != null && RecognizerIntent.EXTRA_LANGUAGE_MODEL.equals(name) ? modell : wert);
        }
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
    public void onDestroy() { // Android beendet den Dienst manchmal, bevor der Abbruch hier ankommt
        uhr.removeCallbacksAndMessages(null);
        Log.i("Testohr", "beendet");
        super.onDestroy();
    }

    @Override
    protected void onStopListening(Callback c) {
    }
}
