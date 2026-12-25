# Does the app tell us when it can't open? It's opened, killed and crashed on a new iPhone, with a pretend site here on the Mac to tell.
# iOS's own crash report (MetricKit) doesn't come on a simulator, so that part isn't tried here.
import json, os, re, shutil, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, HTTPServer

ID, APP, PORT = "uk.co.drakey.showroom", "DrakeyShowroom.app", 8099
os.makedirs("shots", exist_ok=True)
got, answer = [], [204]
class Site(BaseHTTPRequestHandler):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        got.append((time.time(), answer[0], body)); self.send_response(answer[0]); self.end_headers()
    def log_message(self, *a): pass
class Both(HTTPServer): pass
threading.Thread(target=Both(("127.0.0.1", PORT), Site).serve_forever, daemon=True).start()

def sh(*a, t=400):
    try: return subprocess.run(a, capture_output=True, text=True, timeout=t)
    except subprocess.TimeoutExpired: return subprocess.CompletedProcess(a, 124, "", "took too long")
def sim(*a, t=400): return sh("xcrun", "simctl", *a, t=t)
def pid():
    m = re.search(r"^(\d+)\s+\S+\s+UIKitApplication:" + re.escape(ID), sim("spawn", dev, "launchctl", "list", t=60).stdout, re.M)
    return m[1] if m else None
def wait(yes, t):
    end = time.time() + t
    while time.time() < end and not yes(): time.sleep(.2)
    return yes()
kinds = lambda since=0: [b["kind"] for _, _, b in got[since:]]
def new(app):
    sim("terminate", dev, ID); sim("uninstall", dev, ID); r = sim("install", dev, app, t=900); assert not r.returncode, r.stderr
def go(link):
    """Follows a link into the app. iOS asks first, so somebody has to tap Open."""
    open("go.yaml", "w").write(f'appId: {ID}\n---\n- openLink: "{link}"\n- tapOn: {{ text: "Open", optional: true }}\n- waitForAnimationToEnd: {{ timeout: 5000 }}\n')
    r = sh(os.path.expanduser("~/.maestro/bin/maestro"), "--device", dev, "test", "go.yaml", t=300)
    if r.returncode: print("the link didn't open:", (r.stdout + r.stderr)[-600:])
def picture(name): sim("io", dev, "screenshot", f"shots/{name}.png")
rows = []
def say(name, ok, **more): rows.append({"on": name, "fine": bool(ok), **more}); print(json.dumps(rows[-1]), flush=True)

def ready(app):   # tells the pretend site, not the real one
    r = sh("/usr/libexec/PlistBuddy", "-c", "Print :DrakeyReports", app + "/Info.plist"); print(app, "tells", r.stdout.strip())
    assert r.stdout.startswith("https://print-showcase.drakey.co.uk/"), "it hasn't got the site's address"
    sh("/usr/libexec/PlistBuddy", "-c", f"Set :DrakeyReports http://localhost:{PORT}/app-report", app + "/Info.plist"); sh("codesign", "--force", "--sign", "-", app)
for fault in ("start", "page"):
    shutil.copytree(APP, f"{fault}/{APP}", symlinks=True); shutil.copy(f"faulty-{fault}.jsbundle", f"{fault}/{APP}/main.jsbundle"); ready(f"{fault}/{APP}")
real = "real/" + APP; shutil.copytree(APP, real, symlinks=True); ready(real)

runtimes = [r for r in json.loads(sim("list", "runtimes", "-j").stdout)["runtimes"] if r["isAvailable"] and r["name"].startswith("iOS")]
runtimes.sort(key=lambda r: ([int(n) for n in r["version"].split(".")], len(r["supportedDeviceTypes"])), reverse=True)
kind = [k for k in runtimes[0]["supportedDeviceTypes"] if re.fullmatch(r"iPhone \d+", k["name"])][-1]
dev = sim("create", "crash", kind["identifier"], runtimes[0]["identifier"]).stdout.strip()
print(kind["name"], runtimes[0]["version"]); sim("boot", dev, t=900); sim("bootstatus", dev, "-b", t=2400)

FULL = ["code", "open", "settled", "start"]
# somebody who's never had it
new(real); sim("launch", dev, ID); wait(lambda: "settled" in kinds(), 150); time.sleep(3)
say("the first time", sorted(set(kinds())) == FULL and len({b["id"] for *_, b in got}) == 1 and pid(), kinds=kinds(), notes=[b for *_, b in got])
go("drakeyshowroom://about"); time.sleep(4); picture("about"); sim("ui", dev, "appearance", "dark"); time.sleep(3); picture("about-dark"); sim("ui", dev, "appearance", "light")
sim("terminate", dev, ID); n = len(got); sim("launch", dev, ID); time.sleep(40)
say("the second time: nothing to say", kinds(n) == [] and pid(), kinds=kinds(n))

# closed by iOS while it's opening
new(real); n = len(got); sim("launch", dev, ID); wait(lambda: "start" in kinds(n), 60)
p = pid(); os.kill(int(p), 11) if p else None; time.sleep(3); killed = got[n:]; first = killed[0][2]["id"] if killed else None
say("killed while it was opening", first and not pid(), kinds=kinds(n))
n = len(got); sim("launch", dev, ID); wait(lambda: "settled" in kinds(n), 150)
un = [b for *_, b in got[n:] if b["kind"] == "unfinished"]
say("and opened again: says so", len(un) == 1 and un[0]["id"] == first and "settled" in kinds(n), kinds=kinds(n), unfinished=un)

# our own code can't start. It's only opened the once
bad = f"start/{APP}"; new(bad); n = len(got); sim("launch", dev, ID); wait(lambda: "crash" in kinds(n), 60); time.sleep(8)
fell = [b for *_, b in got[n:] if b["kind"] == "crash"]
say("crashed, opened once", fell and "Put in on purpose" in fell[0].get("text", "") and not pid(), kinds=kinds(n), text=fell[0]["text"][:900] if fell else None); picture("crashed")

# switched off: not a word
new(bad); n = len(got); sim("launch", dev, ID, "-reports.off", "YES"); time.sleep(25)
say("switched off", kinds(n) == [], kinds=kinds(n))

# the site's in trouble. What it had to say is kept for the next time
answer[0] = 500; new(real); n = len(got); sim("launch", dev, ID); wait(lambda: "settled" in kinds(n), 150); time.sleep(3); told = {b["kind"] for *_, b in got[n:]}
answer[0] = 204; sim("terminate", dev, ID); n = len(got); sim("launch", dev, ID); time.sleep(30)
say("the site was in trouble", told == set(FULL) and set(kinds(n)) == set(FULL), then=sorted(told), again=kinds(n))
sim("terminate", dev, ID); n = len(got); sim("launch", dev, ID); time.sleep(25); say("and only once", kinds(n) == [], kinds=kinds(n))

# a page that can't be drawn: the app stays, and says
new(f"page/{APP}"); sim("launch", dev, ID); time.sleep(40); n = len(got); go("drakeyshowroom://details/willis-tower"); wait(lambda: "error" in kinds(n), 40)
oops = [b for *_, b in got[n:] if b["kind"] == "error"]; picture("page")
say("a page that can't be drawn", oops and "Put in on purpose" in oops[0]["text"] and pid(), kinds=kinds(n), text=oops[0]["text"][:600] if oops else None)

json.dump({"rows": rows, "got": got}, open("shots/crash.json", "w"), indent=1); sim("shutdown", dev); sim("delete", dev)
print(sum(r["fine"] for r in rows), "of", len(rows), "fine"); sys.exit(0 if all(r["fine"] for r in rows) else 1)
