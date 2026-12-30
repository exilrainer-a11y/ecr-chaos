# Vorübergehend: Was macht Google Maps mit den Links aus „Buzz lädt“, entsperrt und gesperrt?
import re, subprocess, threading, time, os
os.makedirs("bilder", exist_ok=True)
MAPS = "com.google.android.apps.maps"
def adb(*a, t=60):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t).stdout
    except subprocess.TimeoutExpired: return b""
def sh(c): return adb("shell", c).decode(errors="replace").replace("\r", "")
def bild(n): open(f"bilder/{n}.png", "wb").write(adb("exec-out", "screencap", "-p"))
def xml(): sh("uiautomator dump /sdcard/x.xml"); return sh("cat /sdcard/x.xml")
def ort():
    while True: adb("emu", "geo", "fix", "9.4797", "51.3127", t=10); time.sleep(1.5)
threading.Thread(target=ort, daemon=True).start()
def knoepfe(x): return [(m[1] or m[2], *map(int, m.groups()[2:])) for m in re.finditer(r'<node[^>]*? text="([^"]*)"[^>]*? content-desc="([^"]*)"[^>]*? bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x) if m[1] or m[2]]
WEG = re.compile(r"^(skip|got it|no thanks|not now|ok|okay|continue|accept|agree|while using the app|dismiss|close|turn on|i agree|accept & continue|not interested)$", re.I)
def lage(n):
    d = sh(f"dumpsys activity services {MAPS}"); dienst = sorted(set(re.findall(r"ServiceRecord\{\S+ \S+ [^/]+/(\S+?)[ }]", d))); vorn = re.findall(r"isForeground=true", d)
    oben = re.search(r"topResumedActivity=ActivityRecord\{\S+ \S+ (\S+)", sh("dumpsys activity activities")); nav = [s for s in dienst if re.search("nav|guid", s, re.I)]
    meldung = [z.strip()[:160] for z in sh("dumpsys notification --noredact").split("\n") if re.search(r"android\.(title|text)=", z)][:8]
    k = "gesperrt" if re.search(r"(mShowingLockscreen|isKeyguardShowing|mKeyguardShowing|showing)=true", sh("dumpsys window policy") + sh("dumpsys activity activities | grep -i keyguard")) else "entsperrt"
    print(f"   [{n}] {k}; oben: {oben and oben[1]}; Navigationsdienst: {nav}; im Vordergrund: {len(vorn)}; Meldungen: {meldung}", flush=True)
def durch(n, s=14, tippen=True): # wartet und bestätigt dabei Einmal-Hinweise von Google Maps
    ende = time.time() + s; i = 0
    while time.time() < ende:
        x = xml(); k = knoepfe(x); print(f"   ({n} {i}) " + " | ".join(t[:50] for t, *_ in k[:26]), flush=True); i += 1
        z = next((q for q in k if WEG.match(q[0].strip())), None) if tippen else None
        if z: print("     tippe", z[0], flush=True); sh(f"input tap {(z[1] + z[3]) // 2} {(z[2] + z[4]) // 2}")
        time.sleep(2)
    bild(n); lage(n)
print("Android", sh("getprop ro.build.version.release").strip(), "| Maps", re.findall(r"versionName=(\S+)", sh(f"dumpsys package {MAPS}"))[:2], "| Android Auto:", sh("pm list packages | grep -iE 'gearhead|projection|companion'").split() or "nicht vorhanden", "| Play:", sh("pm list packages | grep vending").split(), flush=True)
for r in ("ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "POST_NOTIFICATIONS", "ACTIVITY_RECOGNITION"): sh(f"pm grant {MAPS} android.permission.{r}")
sh(f"monkey -p {MAPS} -c android.intent.category.LAUNCHER 1"); time.sleep(6); print("Erster Start"); durch("00-start", 24)
Z, S = "49.7939,9.9333", "50.55,9.70"
W = {"A-dir-stopp": f"https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination={Z}&waypoints={S}", "B-nav-stopp": f"google.navigation:q={Z}&waypoints={S}&mode=d", "C-nav-ohne": f"google.navigation:q={S}&mode=d", "D-dir-ohne": f"https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination={S}"}
def start(u): print("  ", sh(f"am start -a android.intent.action.VIEW -d '{u}' {'-p ' + MAPS if u.startswith('google') else ''}").strip().replace("\n", " ")[:220], flush=True)
for n, u in W.items():
    print("==", n, u, flush=True); sh(f"am force-stop {MAPS}"); time.sleep(1); start(u); time.sleep(5); durch(n, 16)
def entsperre(): sh("input keyevent 224"); time.sleep(1); sh("wm dismiss-keyguard"); time.sleep(1.5); sh("input text 1234"); sh("input keyevent 66"); time.sleep(2)
print("== PIN:", sh("locksettings set-pin 1234").strip(), flush=True)
for n in ("A-dir-stopp", "C-nav-ohne"):
    sh(f"am force-stop {MAPS}"); sh("input keyevent 3"); sh("input keyevent 223"); time.sleep(4); print("== gesperrt", n, flush=True); lage("vorher"); start(W[n]); time.sleep(9); lage("gesperrt, nach dem Start"); bild("sperre-" + n); entsperre(); bild("entsperrt-" + n); durch("nach-Sperre-" + n, 12)
