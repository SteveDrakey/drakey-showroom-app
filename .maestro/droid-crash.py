# Does the Android app tell us when it can't open? It's opened, killed and crashed on a pretend phone, with a pretend site on this machine to tell. (.maestro/crash.py is the iPhone's.)
# droid-crash.py <app that tells 10.0.2.2:8099>. Next to it: faulty-start.apk and faulty-page.apk, the same app with mistakes put in on purpose (faults.py).
import json, os, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, HTTPServer

ID, REAL = "uk.co.drakey.showroom", sys.argv[1]
os.makedirs("shots", exist_ok=True)
got, answer = [], [204]
class Site(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        got.append(body); self.send_response(answer[0]); self.end_headers()
    def log_message(self, *a): pass
threading.Thread(target=HTTPServer(("0.0.0.0", 8099), Site).serve_forever, daemon=True).start()

def adb(*a, t=300):
    try: return subprocess.run(["adb", *a], capture_output=True, text=True, timeout=t)
    except subprocess.TimeoutExpired: return subprocess.CompletedProcess(a, 124, "", "took too long")
def sh(*a, t=120): return adb("shell", *a, t=t).stdout.strip()
def pid(): return (sh("pidof", ID).split() or [None])[0]
def wait(yes, t):
    end = time.time() + t
    while time.time() < end and not yes(): time.sleep(.2)
    return yes()
kinds = lambda since=0: [b["kind"] for b in got[since:]]
def new(app):
    adb("uninstall", ID); r = adb("install", app); assert "Success" in r.stdout, r.stdout + r.stderr
def go(): sh("am", "start", "-W", "-n", f"{ID}/.MainActivity")
def stop(): sh("input", "keyevent", "HOME"); time.sleep(4); sh("am", "force-stop", ID); time.sleep(2)
def picture(name): open(f"shots/{name}.png", "wb").write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)
rows = []
def say(name, ok, **more): rows.append({"on": name, "fine": bool(ok), **more}); print(json.dumps(rows[-1]), flush=True)
def of(kind, n): return [b for b in got[n:] if b["kind"] == kind]

adb("root"); time.sleep(5); adb("wait-for-device"); print("we are", sh("whoami"), "on Android", sh("getprop", "ro.build.version.release"))
FULL = ["code", "open", "settled", "start"]
# somebody who's never had it
new(REAL); go(); wait(lambda: "settled" in kinds(), 200); time.sleep(3)
say("the first time", sorted(kinds()) == FULL and len({b["id"] for b in got}) == 1 and pid(), kinds=kinds(), notes=got[:])
sh("am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "drakeyshowroom://about", ID); time.sleep(12); picture("about")
stop(); n = len(got); go(); time.sleep(50)
say("the second time: nothing to say", kinds(n) == [] and pid(), kinds=kinds(n))

# a crash that isn't in Kotlin, like one in the 3D. Android's the only one who knows
p = pid(); sh("kill", "-11", p); time.sleep(8); gone = pid() != p; stop(); n = len(got); go(); wait(lambda: "settled" in kinds(n), 200)
fell = of("system", n)
say("crashed below Kotlin, and opened again", gone and len(fell) == 1 and "SIGSEGV" in fell[0].get("text", "") and "#00" in fell[0]["text"] and "#03" in fell[0]["text"], kinds=kinds(n), text=fell[0].get("text") if fell else None)

# stuck: nothing it's asked gets an answer, and Android closes it
time.sleep(5); p = pid(); sh("kill", "-19", p); n = len(got)
for _ in range(8): sh("input", "tap", "300", "900", t=20); time.sleep(3)
wait(lambda: pid() != p, 60); gone = pid() != p
if gone: go(); wait(lambda: "system" in kinds(n), 90)
else: sh("kill", "-9", p); go(); time.sleep(30)
stuck = of("system", n); say("stopped answering, and opened again", stuck and "stopped answering" in stuck[0]["text"], gone=gone, kinds=kinds(n), text=stuck[0]["text"][:700] if stuck else None)

# killed while it's opening
new(REAL); n = len(got); go(); wait(lambda: "start" in kinds(n), 60); p = pid(); sh("kill", "-9", p) if p else None; time.sleep(3)
first = got[n]["id"] if len(got) > n else None; opened = "settled" in kinds(n); n = len(got); go(); wait(lambda: "settled" in kinds(n), 200)
un = of("unfinished", n); say("killed while it was opening, and opened again", not opened and len(un) == 1 and un[0]["id"] == first and "settled" in kinds(n), kinds=kinds(n), unfinished=un)

# our own code can't start. It's only opened the once
new("faulty-start.apk"); n = len(got); go(); wait(lambda: "crash" in kinds(n), 90); time.sleep(6); fell = of("crash", n)
say("crashed, opened once", fell and "Put in on purpose" in fell[0].get("text", ""), kinds=kinds(n), text=fell[0]["text"][:900] if fell else None); picture("crashed")

# switched off: not a word
new("faulty-start.apk"); uid = sh("stat", "-c", "%u", f"/data/data/{ID}"); prefs = f"/data/data/{ID}/shared_prefs"
sh(f"mkdir -p {prefs}; echo '<map><boolean name=\"off\" value=\"true\" /></map>' > {prefs}/uk.co.drakey.reports.xml; chown -R {uid}:{uid} {prefs}; chmod 771 {prefs}; chmod 660 {prefs}/*; restorecon -R {prefs}")
n = len(got); go(); time.sleep(30); say("switched off", kinds(n) == [], kinds=kinds(n))

# the site's in trouble. What it had to say is kept for the next time
answer[0] = 500; new(REAL); n = len(got); go(); wait(lambda: "settled" in kinds(n), 200); time.sleep(6); told = set(kinds(n))
answer[0] = 204; stop(); n = len(got); go(); time.sleep(35)
say("the site was in trouble", told == set(FULL) and sorted(kinds(n)) == FULL, then=sorted(told), again=kinds(n))
stop(); n = len(got); go(); time.sleep(30); say("and only once", kinds(n) == [], kinds=kinds(n))

# a page that can't be drawn: the app stays, and says
new("faulty-page.apk"); go(); time.sleep(45); n = len(got); sh("am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", "drakeyshowroom://details/willis-tower", ID); wait(lambda: "error" in kinds(n), 60)
oops = of("error", n); picture("page")
say("a page that can't be drawn", oops and "Put in on purpose" in oops[0]["text"] and pid(), kinds=kinds(n), text=oops[0]["text"][:600] if oops else None)

json.dump({"rows": rows, "got": got}, open("shots/crash.json", "w"), indent=1)
open("shots/log.txt", "w").write(adb("logcat", "-d", "-t", "4000").stdout)
print(sum(r["fine"] for r in rows), "of", len(rows), "fine"); sys.exit(0 if all(r["fine"] for r in rows) else 1)
