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
import android.speech.tts.Voice;
import android.util.Log;
import java.util.Locale;
import java.util.Set;

/**
 * Spricht einen Satz auf demselben Weg wie die Ansagen einer Navigation, mit Android Auto also über die Lautsprecher im Auto.
 * Ist der Ton gerade belegt oder redet jemand dazwischen, versucht sie es noch einmal, solange die Geduld reicht. Versagt die
 * Sprachausgabe, startet sie sie neu.
 */
class Ansage extends UtteranceProgressListener implements AudioManager.OnAudioFocusChangeListener {
    /** Erfährt „laeuft“ und zum Schluss genau einmal „fertig“, „belegt“ oder „stumm“. */
    interface Zuhoerer {
        void stand(Ansage wer, String stand);
    }

    private static final long NOCHMAL_MS = 5_000;
    private static final long HAENGT_MS = 30_000; // danach hat sich die Sprachausgabe aufgehängt
    private static final long NEUSTART_MS = 2_000;
    private static final int PANNEN = 3; // so oft darf sie versagen
    private static final int LAUTER_MB = 900; // 9 dB: Google Maps spricht deutlich lauter als die Sprachausgabe von Android

    private final Handler uhr = new Handler(Looper.getMainLooper());
    private final Context c;
    private final String text;
    private final long bis; // so lange versucht sie es
    private final Zuhoerer wer;
    private final AudioManager ton;
    private final AudioAttributes art;
    private final AudioFocusRequest vorrang;
    private TextToSpeech stimme;
    private int pannen;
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
            panne("hängt");
        }
    };
    private final Runnable neustart = new Runnable() {
        @Override
        public void run() {
            starte();
        }
    };

    Ansage(Context c, String text, long geduldMs, Zuhoerer wer) {
        this.c = c;
        this.text = text;
        this.wer = wer;
        bis = SystemClock.elapsedRealtime() + geduldMs;
        ton = c.getSystemService(AudioManager.class);
        art = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
        // Musik hält an, statt nur leiser zu werden. Nur so kommt der Ton im Auto zuverlässig an
        vorrang = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(art)
                .setWillPauseWhenDucked(true).setOnAudioFocusChangeListener(this, uhr).build();
        starte();
    }

    /** Startet die Sprachausgabe. Ist sie bereit, spricht sie. */
    private void starte() {
        uhr.postDelayed(haengt, HAENGT_MS);
        final int lauf = pannen;
        stimme = new TextToSpeech(c, new TextToSpeech.OnInitListener() {
            @Override
            public void onInit(final int erfolg) {
                uhr.post(new Runnable() { // kommt manchmal, bevor „stimme“ gesetzt ist
                    @Override
                    public void run() {
                        if (vorbei || lauf != pannen) return;
                        if (erfolg != TextToSpeech.SUCCESS) {
                            panne("startet nicht, " + erfolg);
                            return;
                        }
                        waehleStimme();
                        sprich();
                    }
                });
            }
        });
        stimme.setAudioAttributes(art);
        stimme.setOnUtteranceProgressListener(this);
    }

    /** Deutsch, und zwar möglichst eine Stimme, die auch im Funkloch spricht. Fehlt beides, spricht eben die eingestellte. */
    private void waehleStimme() {
        try {
            stimme.setLanguage(Locale.GERMANY);
            Set<Voice> alle = stimme.getVoices();
            if (!ohneNetz(stimme.getVoice()) && alle != null) for (Voice v : alle) {
                if (!"de".equals(v.getLocale().getLanguage()) || !ohneNetz(v)) continue;
                stimme.setVoice(v);
                break;
            }
            Log.i("Ansage", "Stimme: " + stimme.getVoice());
        } catch (RuntimeException e) { // Manche Sprachausgaben kennen keine einzelnen Stimmen
            Log.w("Ansage", e);
        }
    }

    private static boolean ohneNetz(Voice v) {
        return v != null && !v.isNetworkConnectionRequired() && !v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
    }

    /** Die Sprachausgabe hat versagt, zum Beispiel weil sie die Stimme erst noch holt. Oft klappt es nach einem Neustart. */
    private void panne(String was) {
        if (vorbei) return;
        Log.w("Ansage", "Sprachausgabe " + was);
        satz++;
        uhr.removeCallbacks(haengt);
        ton.abandonAudioFocusRequest(vorrang);
        stimme.shutdown();
        if (++pannen == PANNEN) schluss("stumm");
        else uhr.postDelayed(neustart, NEUSTART_MS);
    }

    private void sprich() {
        uhr.removeCallbacks(sprich);
        if (vorbei) return;
        if (ton.getMode() == AudioManager.MODE_RINGTONE || ton.requestAudioFocus(vorrang) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            spaeter();
            return;
        }
        verstaerke();
        uhr.removeCallbacks(haengt);
        uhr.postDelayed(haengt, HAENGT_MS);
        if (stimme.speak(text, TextToSpeech.QUEUE_FLUSH, spur, String.valueOf(++satz)) != TextToSpeech.SUCCESS) panne("nimmt nichts an");
    }

    /** Erst jetzt und jedes Mal neu: Eine Verstärkung, die schon während eines Telefonats da war, wirkte danach manchmal nicht. */
    private void verstaerke() {
        if (lauter != null) lauter.release();
        lauter = null;
        spur.clear();
        int nr = ton.generateAudioSessionId();
        try {
            lauter = new LoudnessEnhancer(nr);
            lauter.setTargetGain(LAUTER_MB);
            lauter.setEnabled(true);
            spur.putInt(TextToSpeech.Engine.KEY_PARAM_SESSION_ID, nr);
        } catch (RuntimeException e) {
            // Das Gerät kann nicht verstärken: dann eben leiser
        }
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
                else if ("fertig".equals(stand)) schluss(stand);
                else panne(stand);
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
        onError(nr, 0);
    }

    @Override
    public void onError(String nr, int warum) {
        meldung(nr, "meldet Fehler " + warum);
    }
}
