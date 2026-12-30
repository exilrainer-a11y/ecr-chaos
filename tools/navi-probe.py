# Vorübergehend: Lässt sich das echte Android Auto auf dem simulierten Handy mit Googles Auto-Simulator (DHU) benutzen?
import re, subprocess, time, os
os.makedirs("bilder", exist_ok=True); AA = "com.google.android.projection.gearhead"
def adb(*a, t=60):
    try: return subprocess.run(["adb", *a], capture_output=True, timeout=t).stdout
    except subprocess.TimeoutExpired: return b""
def sh(c): return adb("shell", c).decode(errors="replace").replace("\r", "")
def bild(n): open(f"bilder/{n}.png", "wb").write(adb("exec-out", "screencap", "-p"))
def texte(): sh("uiautomator dump /sdcard/x.xml"); return [t for p in re.findall(r'text="([^"]*)"[^>]*? content-desc="([^"]*)"', sh("cat /sdcard/x.xml")) for t in p if t]
p = sh(f"dumpsys package {AA}"); print("Android", sh("getprop ro.build.version.release").strip(), "Android Auto", re.findall(r"version(?:Name|Code)=(\S+)", p)[:4], sh(f"pm path {AA}").strip(), flush=True)
print("Größe", sh("ls -la $(pm path " + AA + " | sed 's/package://' | tr '\\n' ' ')").strip()); print("Play-Dienste", re.findall(r"versionName=(\S+)", sh("dumpsys package com.google.android.gms"))[:1])
print("Aktivitäten", sorted(set(re.findall(rf"{AA}/(\S+)", p)))[:60], flush=True)
print(sh(f"cmd package query-activities --brief -p {AA} | head -40"))
for n, c in (("einstellungen", f"am start -a android.settings.SETTINGS"), ("aa-start", f"monkey -p {AA} -c android.intent.category.LAUNCHER 1"), ("aa-einst", f"am start -n {AA}/com.google.android.projection.gearhead.companion.settings.DefaultSettingsActivity"), ("aa-einst2", f"am start -a com.google.android.projection.gearhead.SETTINGS")):
    print("==", n, sh(c).strip().replace("\n", " ")[:300], flush=True); time.sleep(6); bild(n); print("  ", texte()[:40], re.findall(r"topResumedActivity=ActivityRecord\{\S+ \S+ (\S+)", sh("dumpsys activity activities"))[:1], flush=True)
