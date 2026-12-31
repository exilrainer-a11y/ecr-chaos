package de.buzzlaedt.app;

import android.Manifest;
import android.app.Activity;
import android.app.ActivityOptions;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.Display;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.GeolocationPermissions;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.util.List;
import org.json.JSONObject;

/**
 * Hülle um die Webseite „Buzz lädt“ (web/laden). Sie zeigt sie auf dem Handy und, solange das Auto steht,
 * über Android Auto auf dem Bildschirm im Auto. Karte, Preise und Ladeplan stecken allein in der Webseite,
 * deshalb hat die App immer denselben Stand wie die Browser-Version.
 *
 * Keine Lambdas: Der Übersetzer dalvik-exchange kennt sie nicht.
 */
public class MainActivity extends Activity {
    static final String SEITE = "https://exilrainer-a11y.github.io/ecr-chaos/laden/";
    private static final int ORTUNG = 1;
    private static final int MIKROFON = 2;
    private static final int MITTEILUNG = 3;

    private LinearLayout rahmen;
    private View statusstreifen;
    private WebView web;
    private int abstuerze;
    private boolean bord; // läuft gerade auf dem Bildschirm im Auto
    private boolean vorn;
    private static MainActivity uebergibt; // die Ansicht im Auto, die gerade etwas an das Handy übergibt
    private Uri uebergeben;
    private boolean meldetSich; // das Handy hat auf diese Übergabe schon geantwortet
    private final Handler uhr = new Handler(Looper.getMainLooper());
    private final Runnable ersatz = new Runnable() {
        @Override
        public void run() { // Das Handy meldet sich nicht. Webseiten leitet Android Auto auch von sich aus dorthin um
            if (Uebergabe.MIKROFON.equals(uebergeben)) { // dann über Android Auto selbst, es verweist auf das Handy
                frageMikrofon();
                return;
            }
            String stand = "ersatz";
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Vorheizen.uebernimm(MainActivity.this, uebergeben)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (ActivityNotFoundException | SecurityException e) {
                stand = "fehlt";
            }
            stand(stand);
        }
    };
    private final Runnable schluss = new Runnable() {
        @Override
        public void run() { // macht den Bildschirm im Auto für die Navigation frei
            schliesse();
        }
    };
    private SpeechRecognizer ohr;
    private Ansage probe; // „Ansage testen“
    private Runnable danach; // geht nach der Frage nach den Mitteilungen weiter
    private String ortFuer;
    private GeolocationPermissions.Callback ortAntwort;

    @Override
    protected void onCreate(Bundle zustand) {
        super.onCreate(zustand);
        bord = imAuto();
        statusstreifen = new View(this);
        statusstreifen.setBackgroundColor(getColor(R.color.marke));
        rahmen = new LinearLayout(this);
        rahmen.setOrientation(LinearLayout.VERTICAL);
        rahmen.addView(statusstreifen, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0));
        rahmen.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets w) { // nichts liegt unter Statusleiste, Kamera oder Tastatur
                Insets i = w.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                statusstreifen.getLayoutParams().height = i.top;
                statusstreifen.requestLayout();
                v.setPadding(i.left, 0, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            }
        });
        setContentView(rahmen);
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, new OnBackInvokedCallback() {
            @Override
            public void onBackInvoked() {
                zurueck();
            }
        });
        String link = zustand == null ? geteilterLink(getIntent()) : null;
        zeige(link == null ? SEITE : link);
    }

    private boolean imAuto() {
        return getDisplay().getDisplayId() != Display.DEFAULT_DISPLAY;
    }

    /** Ist die App vom Handy ins Auto gewechselt oder zurück, startet die Ansicht neu. Android sagt das nicht immer von sich aus. */
    private boolean umgezogen() {
        if (imAuto() == bord) return false;
        recreate();
        return true;
    }

    /** Baut die Webansicht neu auf und öffnet darin die Adresse. */
    private void zeige(String adresse) {
        still();
        if (web != null) {
            rahmen.removeView(web);
            web.destroy();
        }
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // Ladekarten, Strecken und der Zugang zu Home Assistant
        s.setUseWideViewPort(true); // die Seite legt ihre Breite selbst fest, siehe bord.js
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100);
        s.setUserAgentString(s.getUserAgentString() + " BuzzLaedtApp/6" + (bord ? " BuzzLaedtBord" : ""));
        web.setWebViewClient(new Seiten());
        web.setWebChromeClient(new Ortung());
        rahmen.addView(web, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        faerbe();
        web.loadUrl(adresse);
    }

    private void faerbe() {
        int grund = getColor(R.color.grund);
        rahmen.setBackgroundColor(grund);
        web.setBackgroundColor(grund);
        boolean nacht = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        // Erst eine geänderte Einstellung lässt die Webansicht hell und dunkel neu auswerten. Die Anmeldeseite wird nachts so auch dunkel.
        web.getSettings().setAlgorithmicDarkeningAllowed(nacht);
        getWindow().getInsetsController().setSystemBarsAppearance(nacht ? 0 : WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS | WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
    }

    /** Zurück schließt erst, was in der Seite offen ist. Danach verschwindet die App. */
    private void zurueck() {
        String hier = web.getUrl();
        if (hier != null && hier.startsWith(SEITE)) web.evaluateJavascript("!!(window.zurueck && window.zurueck())", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String erledigt) {
                if (!"true".equals(erledigt)) schliesse();
            }
        });
        else if (hier != null && hier.startsWith("http")) zeige(SEITE); // von der Anmeldung bei Home Assistant
        else schliesse(); // von der Fehlerseite
    }

    /** Auf dem Handy bleibt die App im Hintergrund. Im Auto muss sie sich beenden, sonst bliebe dort ein leeres Bild stehen. */
    private void schliesse() {
        if (bord) finishAndRemoveTask();
        else moveTaskToBack(true);
    }

    /** Link aus „Für die Familie freigeben“: trägt die Adresse von Home Assistant ein. Fremde Links zählen nicht. */
    private static String geteilterLink(Intent i) {
        String text = Intent.ACTION_SEND.equals(i.getAction()) ? i.getStringExtra(Intent.EXTRA_TEXT) : null;
        int ab = text == null ? -1 : text.indexOf(SEITE);
        return ab < 0 ? null : text.substring(ab).split("\\s")[0];
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String link = geteilterLink(i);
        if (link != null) zeige(link);
        else if (Intent.ACTION_SEND.equals(i.getAction())) Toast.makeText(this, "Das ist kein Link aus Buzz lädt.", Toast.LENGTH_LONG).show();
    }

    @Override
    public void onConfigurationChanged(Configuration neu) {
        super.onConfigurationChanged(neu);
        if (umgezogen()) return;
        // Hell und dunkel wechseln, ohne den Ladeplan zu verlieren. Android frischt das Thema einer laufenden App nicht selbst auf.
        getTheme().applyStyle(R.style.Buzz, true);
        faerbe();
    }

    @Override
    protected void onPause() {
        super.onPause();
        vorn = false;
        still();
        // Nicht bei der Frage nach dem Standort: Eine pausierte Seite bekommt die Antwort nicht mit und fragt sofort wieder
        if (ortAntwort == null) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        vorn = true;
        web.onResume();
        umgezogen();
    }

    @Override
    public void onWindowFocusChanged(boolean hat) {
        super.onWindowFocusChanged(hat);
        if (hat) umgezogen();
    }

    @Override
    public void onUserInteraction() {
        super.onUserInteraction();
        uhr.removeCallbacks(schluss); // wer gerade tippt, will noch hierbleiben
    }

    @Override
    protected void onDestroy() {
        uhr.removeCallbacksAndMessages(null);
        if (uebergibt == this) uebergibt = null;
        still();
        if (probe != null) probe.still();
        rahmen.removeView(web);
        web.destroy();
        super.onDestroy();
    }

    private boolean darfOrten() {
        return checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int nr, String[] rechte, int[] antworten) {
        super.onRequestPermissionsResult(nr, rechte, antworten);
        if (nr == MIKROFON) hoere();
        if (nr == MITTEILUNG && danach != null) {
            Runnable tun = danach;
            danach = null;
            tun.run();
        }
        if (nr != ORTUNG || ortAntwort == null) return;
        ortAntwort.invoke(ortFuer, darfOrten(), false);
        ortAntwort = null;
    }

    /** Die Erinnerung ans Vorheizen steht auch als Mitteilung auf dem Handy. Gefragt wird nur dort, gesprochen wird auch ohne sie. */
    private void mitMitteilung(Runnable tun) {
        if (bord || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            tun.run();
            return;
        }
        danach = tun;
        requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, MITTEILUNG);
    }

    /** „Ansage testen“: spricht denselben Satz auf demselben Weg wie die Erinnerung unterwegs. */
    private void sprich(String text) {
        if (probe != null) probe.still();
        probe = new Ansage(getApplicationContext(), text, 0, new Ansage.Zuhoerer() {
            @Override
            public void stand(Ansage wer, String stand) {
                if (wer == probe) web.evaluateJavascript("window.ansage && window.ansage('" + stand + "')", null);
            }
        });
    }

    /** Fremde Seiten und Google Maps öffnen sich immer auf dem Handy, denn im Auto lässt Android Auto keine anderen Apps zu. */
    private void aufDemHandy(final Uri ziel) {
        if (!bord) {
            Runnable auf = new Runnable() {
                @Override
                public void run() {
                    if (!Uebergabe.oeffne(MainActivity.this, ziel)) Toast.makeText(MainActivity.this, "Dafür wurde auf dem Handy keine App gefunden.", Toast.LENGTH_LONG).show();
                }
            };
            if (Vorheizen.braucht(ziel)) mitMitteilung(auf);
            else auf.run();
            return;
        }
        uebergibt = this;
        uebergeben = ziel;
        meldetSich = false;
        uhr.removeCallbacksAndMessages(null);
        try {
            startActivity(new Intent(this, Uebergabe.class).setData(ziel).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK),
                    ActivityOptions.makeBasic().setLaunchDisplayId(Display.DEFAULT_DISPLAY).toBundle());
            uhr.postDelayed(ersatz, 4000);
        } catch (SecurityException e) {
            ersatz.run();
        }
    }

    /** Vom Handy: „gesperrt“, „offen“, „fehlt“ oder „abgebrochen“, beim Mikrofon auch „frage“ und „nein“ */
    static void melde(String stand) {
        if (uebergibt != null) uebergibt.stand(stand);
    }

    private void stand(String stand) {
        if (!meldetSich && "abgebrochen".equals(stand)) return; // gilt noch der Übergabe davor
        meldetSich = true;
        uhr.removeCallbacks(ersatz);
        if (Uebergabe.MIKROFON.equals(uebergeben)) {
            if ("offen".equals(stand)) hoere();
            else sprache(stand, "");
            return;
        }
        web.evaluateJavascript("window.uebergabe && window.uebergabe('" + stand + "')", null);
        if ("offen".equals(stand) && Uebergabe.navigation(uebergeben)) uhr.postDelayed(schluss, 4000);
    }

    private void frageMikrofon() {
        sprache("frage", "");
        requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, MIKROFON);
    }

    /** Spracheingabe, siehe sprache.js und für das Auto tasten.js. Zuhören und Verstehen übernimmt die Spracherkennung des Handys. */
    private void hoere() {
        still();
        // Mikrofon und Erlaubnis gehören zum Handy. Für den Bildschirm im Auto kann Android eigene führen
        Context handy = createDeviceContext(Context.DEVICE_ID_DEFAULT);
        if (handy.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            sprache("nein", "");
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(handy)) {
            sprache("fehler", "0");
            return;
        }
        ohr = SpeechRecognizer.createSpeechRecognizer(handy);
        ohr.setRecognitionListener(new Zuhoerer(ohr));
        ohr.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_WEB_SEARCH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "de-DE")
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true));
    }

    private void still() {
        if (ohr == null) return;
        ohr.destroy();
        ohr = null;
    }

    /** Meldet der Seite, wie weit die Spracheingabe ist. */
    private void sprache(String was, String wert) {
        web.evaluateJavascript("window.sprache && window.sprache(" + JSONObject.quote(was) + "," + JSONObject.quote(wert) + ")", null);
    }

    private class Zuhoerer implements RecognitionListener {
        private final SpeechRecognizer meins;
        private long gemeldet;

        Zuhoerer(SpeechRecognizer meins) {
            this.meins = meins;
        }

        private void sag(String was, String wert) { // ein schon beendetes Ohr schweigt
            if (ohr == meins) sprache(was, wert);
        }

        private String bestes(Bundle b) {
            List<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            return l == null || l.isEmpty() || l.get(0) == null ? "" : l.get(0);
        }

        @Override
        public void onReadyForSpeech(Bundle b) {
            sag("bereit", "");
        }

        @Override
        public void onRmsChanged(float laut) { // zeigt, ob das Mikrofon etwas aufnimmt
            long jetzt = SystemClock.uptimeMillis();
            if (jetzt - gemeldet < 120) return;
            gemeldet = jetzt;
            sag("pegel", String.valueOf(laut));
        }

        @Override
        public void onPartialResults(Bundle b) {
            sag("teil", bestes(b));
        }

        @Override
        public void onResults(Bundle b) {
            sag("text", bestes(b));
            if (ohr == meins) still();
        }

        @Override
        public void onError(int nr) {
            sag("fehler", String.valueOf(nr));
            if (ohr == meins) still();
        }

        @Override
        public void onBeginningOfSpeech() {
        }

        @Override
        public void onBufferReceived(byte[] b) {
        }

        @Override
        public void onEndOfSpeech() {
        }

        @Override
        public void onEvent(int art, Bundle b) {
        }
    }

    private class Seiten extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest anfrage) {
            Uri ziel = anfrage.getUrl();
            if (!anfrage.isForMainFrame() || ziel.toString().startsWith(SEITE) || anmeldung(ziel)) return false;
            boolean eigen = v.getUrl() != null && v.getUrl().startsWith(SEITE); // Fremde Seiten haben der App nichts zu sagen
            if (!"buzzlaedt".equals(ziel.getScheme())) aufDemHandy(eigen ? ziel : Vorheizen.ohne(ziel));
            else if (eigen) auftrag(ziel.getSchemeSpecificPart());
            return true;
        }

        /** Aufträge der eigenen Seite an die App: „ansage?…“, „hoeren“ und „still“. */
        private void auftrag(final String was) {
            if (was.startsWith("ansage?")) {
                mitMitteilung(new Runnable() {
                    @Override
                    public void run() {
                        sprich(was.substring(7));
                    }
                });
                return;
            }
            still();
            if (!"hoeren".equals(was)) return;
            if (createDeviceContext(Context.DEVICE_ID_DEFAULT).checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) hoere();
            else if (bord) aufDemHandy(Uebergabe.MIKROFON); // im Auto lässt sich nichts freigeben, deshalb fragt das Handy
            else frageMikrofon();
        }

        /** Anmeldeseite von Home Assistant, von unserer Seite aus aufgerufen (ha.js). Sie führt danach hierher zurück. */
        private boolean anmeldung(Uri ziel) {
            String wer = ziel.isHierarchical() && "/auth/authorize".equals(ziel.getPath()) ? ziel.getQueryParameter("client_id") : null;
            return wer != null && wer.length() > 8 && SEITE.startsWith(wer);
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest anfrage, WebResourceError fehler) {
            if (!anfrage.isForMainFrame()) return;
            v.loadDataWithBaseURL(null, "<!doctype html><html lang=de><meta name=viewport content='width=device-width'><style>:root{color-scheme:light dark}"
                    + "body{font:" + (bord ? 28 : 18) + "px/1.5 sans-serif;margin:0;min-height:90vh;display:grid;place-content:center;text-align:center;padding:0 1.5em}"
                    + "a{display:inline-block;margin-top:1em;padding:.8em 1.4em;border-radius:.7em;background:#0b4a5a;color:#fff;font-weight:600;text-decoration:none}</style>"
                    + "<h1 style='margin:0'>Keine Verbindung</h1><p>Die Seite ist gerade nicht erreichbar. Prüf das Internet am Handy und versuch es noch einmal.</p>"
                    + "<p><a href='" + SEITE + "'>Noch einmal versuchen</a></p>", "text/html", "utf-8", null);
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail warum) { // Absturz oder Speichermangel
            // Im Hintergrund nichts neu laden und bei immer neuen Abstürzen aufhören
            if (vorn && !(warum.didCrash() && ++abstuerze > 3)) zeige(SEITE);
            else finish();
            return true;
        }
    }

    private class Ortung extends WebChromeClient {
        @Override
        public void onGeolocationPermissionsShowPrompt(String seite, GeolocationPermissions.Callback antwort) {
            if (!SEITE.startsWith(seite) || darfOrten() || bord) { // im Auto lässt sich nichts freigeben, die Seite verweist dann auf das Handy
                antwort.invoke(seite, SEITE.startsWith(seite) && darfOrten(), false);
                return;
            }
            ortFuer = seite;
            ortAntwort = antwort;
            requestPermissions(new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, ORTUNG);
        }

        @Override
        public void onGeolocationPermissionsHidePrompt() {
            ortAntwort = null;
        }
    }
}
