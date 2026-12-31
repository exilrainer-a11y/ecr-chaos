package de.buzzlaedt.app;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.audiofx.LoudnessEnhancer;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import java.util.Locale;

/**
 * Spricht einen Satz auf demselben Weg wie die Ansagen einer Navigation, mit Android Auto also über die Lautsprecher im Auto.
 * Ist der Ton gerade belegt oder redet jemand dazwischen, versucht sie es noch einmal, solange die Geduld reicht.
 */
class Ansage extends UtteranceProgressListener implements TextToSpeech.OnInitListener, AudioManager.OnAudioFocusChangeListener {
    /** Erfährt „laeuft“ und zum Schluss genau einmal „fertig“, „belegt“ oder „stumm“. */
    interface Zuhoerer {
        void stand(Ansage wer, String stand);
    }

    private static final long NOCHMAL_MS = 5_000;
    private static final long HAENGT_MS = 60_000; // danach hat sich die Sprachausgabe aufgehängt
    private static final int LAUTER_MB = 900; // 9 dB: Google Maps spricht deutlich lauter als die Sprachausgabe von Android

    private final Handler uhr = new Handler(Looper.getMainLooper());
    private final String text;
    private final long bis; // so lange versucht sie es
    private final Zuhoerer wer;
    private final AudioManager ton;
    private final AudioFocusRequest vorrang;
    private final TextToSpeech stimme;
    private final Bundle spur = new Bundle(); // Tonspur, an der die Verstärkung hängt
    private LoudnessEnhancer lauter;
    private int satz; // zählt die Versuche. Meldungen zu einem abgebrochenen Satz gelten nicht mehr
    private boolean vorbei;
    private final Runnable sprich = new Runnable() {
        @Override
        public void run() {
            sprich();
        }
    };
    private final Runnable haengt = new Runnable() {
        @Override
        public void run() {
            schluss("stumm");
        }
    };

    Ansage(Context c, String text, long geduldMs, Zuhoerer wer) {
        this.text = text;
        this.wer = wer;
        bis = SystemClock.elapsedRealtime() + geduldMs;
        ton = c.getSystemService(AudioManager.class);
        AudioAttributes art = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
        // Musik hält an, statt nur leiser zu werden. Nur so kommt der Ton im Auto zuverlässig an
        vorrang = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(art)
                .setWillPauseWhenDucked(true).setOnAudioFocusChangeListener(this, uhr).build();
        int nr = ton.generateAudioSessionId();
        try {
            lauter = new LoudnessEnhancer(nr);
            lauter.setTargetGain(LAUTER_MB);
            lauter.setEnabled(true);
            spur.putInt(TextToSpeech.Engine.KEY_PARAM_SESSION_ID, nr);
        } catch (RuntimeException e) {
            // Das Gerät kann nicht verstärken: dann eben leiser
        }
        uhr.postDelayed(haengt, HAENGT_MS);
        stimme = new TextToSpeech(c, this);
        stimme.setAudioAttributes(art);
        stimme.setOnUtteranceProgressListener(this);
    }

    @Override
    public void onInit(final int erfolg) {
        uhr.post(new Runnable() { // kommt manchmal, bevor „stimme“ gesetzt ist
            @Override
            public void run() {
                if (vorbei) return;
                if (erfolg != TextToSpeech.SUCCESS) {
                    schluss("stumm");
                    return;
                }
                stimme.setLanguage(Locale.GERMANY); // fehlt sie, spricht eben die eingestellte Stimme
                sprich();
            }
        });
    }

    private void sprich() {
        uhr.removeCallbacks(sprich);
        if (vorbei) return;
        if (ton.requestAudioFocus(vorrang) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            spaeter();
            return;
        }
        uhr.removeCallbacks(haengt);
        uhr.postDelayed(haengt, HAENGT_MS);
        if (stimme.speak(text, TextToSpeech.QUEUE_FLUSH, spur, String.valueOf(++satz)) != TextToSpeech.SUCCESS) schluss("stumm");
    }

    private void spaeter() {
        uhr.removeCallbacks(haengt);
        if (SystemClock.elapsedRealtime() + NOCHMAL_MS > bis) schluss("belegt");
        else uhr.postDelayed(sprich, NOCHMAL_MS);
    }

    @Override
    public void onAudioFocusChange(int was) { // Telefon oder Google Maps reden dazwischen
        if (vorbei || was > 0) return;
        satz++;
        stimme.stop();
        ton.abandonAudioFocusRequest(vorrang);
        spaeter();
    }

    /** Beendet die Ansage. Danach meldet sie sich nicht mehr. */
    void still() {
        vorbei = true;
        uhr.removeCallbacksAndMessages(null);
        ton.abandonAudioFocusRequest(vorrang);
        stimme.shutdown();
        if (lauter != null) lauter.release();
    }

    private void schluss(String stand) {
        if (vorbei) return;
        still();
        wer.stand(this, stand);
    }

    /** Die Sprachausgabe meldet sich auf einem anderen Faden. */
    private void meldung(final String nr, final String stand) {
        uhr.post(new Runnable() {
            @Override
            public void run() {
                if (vorbei || !String.valueOf(satz).equals(nr)) return;
                if ("laeuft".equals(stand)) wer.stand(Ansage.this, stand);
                else schluss(stand);
            }
        });
    }

    @Override
    public void onStart(String nr) {
        meldung(nr, "laeuft");
    }

    @Override
    public void onDone(String nr) {
        meldung(nr, "fertig");
    }

    @Override
    public void onError(String nr) {
        meldung(nr, "stumm");
    }
}
