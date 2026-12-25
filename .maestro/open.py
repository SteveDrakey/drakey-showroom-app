# Opens the app on brand new devices and sees whether it's still running: first time, after going away and back, and opened again.
# open.py duo | ipad | iphone | faults | offline | old-<version>. duo: the folding one, on every iOS here that has it, and the version Apple turned down on it too. ipad, iphone: the newest iOS. old-18: one of those, which can take half an hour to start the first time. faults: iOS handing the running app a new window scene, and mistakes put in on purpose (faults.py).
# offline: no internet, and a connection that never answers.
# Prints a table, keeps pictures, logs and crash reports in shots/.
import glob, json, os, re, shutil, subprocess, sys, time

APP, OLD, ID = "DrakeyShowroom.app", "old/DrakeyShowroom.app", "uk.co.drakey.showroom"
REPORTS = os.path.expanduser("~/Library/Logs/DiagnosticReports")
os.makedirs("shots", exist_ok=True)

def sh(*a, t=300):
    try: return subprocess.run(a, capture_output=True, text=True, timeout=t)
    except subprocess.TimeoutExpired as e: return subprocess.CompletedProcess(a, 124, (e.stdout or b"").decode() if isinstance(e.stdout, bytes) else e.stdout or "", "took too long")

def sim(*a, t=300): return sh("xcrun", "simctl", *a, t=t)

runtimes = [r for r in json.loads(sim("list", "runtimes", "-j").stdout)["runtimes"] if r["isAvailable"] and r["name"].startswith("iOS")]
# the iPhone Duo has an iOS of its own, with the same number: the one for everything else goes first
runtimes.sort(key=lambda r: ([int(n) for n in r["version"].split(".")], len(r.get("supportedDeviceTypes", []))), reverse=True)
part = sys.argv[1]; old = part.startswith("old-")
print("iOS here:", [r["version"] for r in runtimes])
for r in runtimes: print(r["version"], [k["name"] for k in r.get("supportedDeviceTypes", [])])

def kind(runtime, want):
    have = [k for k in runtime.get("supportedDeviceTypes", []) if re.fullmatch(want, k["name"])]
    return max(have, key=lambda k: [int(n) for n in re.findall(r"\d+", k["name"])]) if have else None

def pid(dev):
    """Its process number, or None if it isn't running. A busy Mac can take minutes to answer, and no answer isn't a no."""
    for _ in range(5):
        got = sim("spawn", dev, "launchctl", "list", t=120)
        if not got.returncode and got.stdout.strip():
            m = re.search(r"^(\S+)\s+\S+\s+UIKitApplication:" + re.escape(ID), got.stdout, re.M)
            return m[1] if m and m[1] != "-" else None
        time.sleep(10)
    return "no answer"

def crashes(): return set(glob.glob(REPORTS + "/DrakeyShowroom*") + glob.glob(REPORTS + "/**/DrakeyShowroom*", recursive=True))

rows = []
def try_on(runtime, k, name="", steps=None, app=APP):
    name = re.sub(r"\W+", "-", f"{k['name']}-{runtime['version']}-{name}").strip("-")
    dev = sim("create", name, k["identifier"], runtime["identifier"]).stdout.strip()
    row, before = {"on": name}, crashes()
    try:
        sim("boot", dev, t=900); up = sim("bootstatus", dev, "-b", t=3000)
        if up.returncode: row["start"] = "STOPPED the device didn't start: " + (up.stdout + up.stderr)[-150:]
        sim("spawn", dev, "defaults", "write", "-g", "AppleLocale", "-string", "en_US")
        sim("spawn", dev, "defaults", "write", "-g", "AppleLanguages", "-array", "en-US")
        for _ in range(4):
            got = sim("install", dev, app, t=900)
            if not sim("get_app_container", dev, ID).returncode: break
            time.sleep(20); sim("boot", dev, t=900); sim("bootstatus", dev, "-b", t=1500)   # the simulator itself falls over now and then
        else: row["install"] = "NOT INSTALLED " + got.stderr[-300:]
        log = open(f"shots/{name}.txt", "w")
        said = subprocess.Popen(["xcrun", "simctl", "spawn", dev, "log", "stream", "--level", "error", "--style", "compact", "--predicate", 'process == "DrakeyShowroom" OR (process == "SpringBoard" AND eventMessage CONTAINS "drakey")'], stdout=log, stderr=log)
        try:
            if "install" not in row: (steps or usual)(dev, row, name)
        finally: said.kill()
    finally:
        new = crashes() - before
        for f in new: shutil.copy(f, "shots/")
        row["crash reports"] = len(new)
        sim("shutdown", dev); sim("delete", dev)
    rows.append(row); print(row, flush=True)

def picture(dev, name, step): sim("io", dev, "screenshot", f"shots/{name}-{step}.png", t=60)

def usual(dev, row, name):
    for step, wait in (("first", 100 if old else 45), ("back", 20 if old else 12), ("again", 60 if old else 20)):
        if step == "back": sim("launch", dev, "com.apple.Preferences"); time.sleep(6)
        if step == "again": sim("terminate", dev, ID); time.sleep(2)
        was = pid(dev)
        out = sim("launch", dev, ID, t=400)
        time.sleep(wait)
        now = pid(dev)
        row[step] = "NO ANSWER from the simulator" if "no answer" in (was, now) else "open" if now and (step != "back" or now == was) else f"GONE {out.stderr[-120:]}".strip()
        picture(dev, name, step)

def folds(dev, row, name):
    """The usual, then turned on its side and back, and opened and closed if this Xcode can do that from here."""
    usual(dev, row, name); was = pid(dev)
    for hub in ("pose", "posture", "fold", "hinge"):
        for tool in (("simctl",), ("devicectl", "device")):
            said = sh("xcrun", *tool, "help", hub, t=60) if tool[0] == "simctl" else sh("xcrun", *tool, hub, "--help", t=60)
            if not said.returncode and "nrecognized" not in said.stdout + said.stderr: print(tool, hub, said.stdout[:1500], said.stderr[:300])
    for look in ("dark", "light"):
        sim("ui", dev, "appearance", look); time.sleep(4)
    sim("ui", dev, "content_size", "accessibility-extra-large"); time.sleep(5); picture(dev, name, "big-words"); sim("ui", dev, "content_size", "large"); time.sleep(3)
    row["changed about"] = "open" if pid(dev) == was else "GONE"

def ask(p, *lines):
    """Says these to the running app through the debugger. Gives back what it answered."""
    out = sh("xcrun", "lldb", "--batch", "-p", p, *[x for l in lines for x in ("-o", l)], "-o", "detach", t=240)
    return out.stdout + out.stderr

APPL = '(id)[(Class)NSClassFromString(@"UIApplication") sharedApplication]'
COUNT = [f'expr -l objc -O -- (id)[NSString stringWithFormat:@"WINDOWS=%d SCREENS=%d SCENES=%d", (int)[(id)[[(id)[(id)[{APPL} connectedScenes] anyObject] windows] valueForKey:@"rootViewController"] count], (int)[[NSSet setWithArray:(id)[(id)[(id)[{APPL} connectedScenes] anyObject] valueForKeyPath:@"windows.rootViewController"]] count], (int)[(id)[{APPL} connectedScenes] count]]']
def new_scene(dev, row, name):
    """What iOS does to an app that's been away a while: takes its scene, and connects it again when it's opened."""
    sim("launch", dev, ID, t=120); time.sleep(45)
    was = pid(dev); picture(dev, name, "before")
    said = ask(was, *COUNT,
        f'expr -l objc -- id $s = (id)[(id)[{APPL} connectedScenes] anyObject]',
        'expr -l objc -- id $d = (id)[$s delegate]',
        'expr -l objc -- (void)[$d sceneDidDisconnect:$s]',
        'expr -l objc -- (void)[$d scene:$s willConnectToSession:(id)[$s session] options:(id)[(id)[(Class)NSClassFromString(@"UISceneConnectionOptions") alloc] init]]',
        *COUNT)
    time.sleep(20); picture(dev, name, "after")
    more = ask(pid(dev), *COUNT) if pid(dev) else ""
    open(f"shots/{name}-debugger.txt", "w").write(said + "\n=====\n" + more)
    row["windows"] = re.findall(r"WINDOWS=\d+ SCREENS=\d+ SCENES=\d+", said + more)
    row["new scene"] = "open" if pid(dev) == was else "GONE"
    # and still works afterwards
    sim("launch", dev, "com.apple.Preferences"); time.sleep(6); sim("launch", dev, ID, t=120); time.sleep(12); picture(dev, name, "back")
    row["back"] = "open" if pid(dev) == was else "GONE"

def hosts(address):
    """Every name the app asks goes here instead."""
    names = "print-showcase.drakey.co.uk i.etsystatic.com print-preview-virid.vercel.app"
    v6 = f"::1 {names}\\n" if address == "127.0.0.1" else f"100::1 {names}\\n"
    sh("sudo", "sh", "-c", f"[ -f /etc/hosts.was ] || cp /etc/hosts /etc/hosts.was; cp /etc/hosts.was /etc/hosts; printf '{address} {names}\\n{v6}' >> /etc/hosts; dscacheutil -flushcache; killall -HUP mDNSResponder")
def online(): sh("sudo", "sh", "-c", "cp /etc/hosts.was /etc/hosts; dscacheutil -flushcache; killall -HUP mDNSResponder")

def maestro(dev, name, flow): return "fine" if subprocess.run(["bash", ".maestro/run.sh", name, "--device", dev], env={**os.environ, "FLOW": flow}).returncode == 0 else "STOPPED"

def tour(dev, row, name):
    """Round the app with nothing answering. Then the internet comes back, and so should the pictures."""
    row["tour"] = maestro(dev, name, "offline")
    was = pid(dev); online(); time.sleep(5)
    row["online again"] = maestro(dev, name, "online-again")
    row["still the same app"] = "open" if was and pid(dev) == was else "GONE"

newest = runtimes[0]
latest = [r for r in runtimes if r["version"] == newest["version"]]
WANT = {"ipad": [r"iPad Pro 11.*", r"iPad mini.*", r"iPad \(.*", r"iPad Air 11.*"], "iphone": [r"iPhone \d+ Pro Max", r"iPhone Duo.*", r"iPhone \d+e", r"iPhone \d+", r"iPhone Air.*"]}
if old: WANT, latest = {part: [r"iPhone \d+", r"iPad Pro 11.*"]}, [r for r in runtimes if r["version"].startswith(part[4:])][:1]
if part in WANT:
    if not latest: sys.exit("this Mac hasn't got iOS " + part[4:])
    for w in WANT[part]:
        found = [(r, k) for r in latest if (k := kind(r, w))]
        if found: try_on(*found[0])
        else: print("none here:", w)
if part == "duo":
    print(sim("help").stdout); print(sh("xcrun", "devicectl", "device", "--help", t=60).stdout)
    for r in runtimes:
        k = kind(r, r"iPhone Duo.*")
        if k and len(r.get("supportedDeviceTypes", [])) < 5: try_on(r, k, "", folds); os.path.isdir(OLD) and try_on(r, k, "the last version", folds, OLD)
phone, pad = kind(newest, r"iPhone \d+"), kind(newest, r"iPad Pro 11.*")
if part == "faults":
    try_on(newest, phone, "new scene", new_scene)
    if os.path.isdir(OLD): try_on(newest, phone, "new scene, the last version", new_scene, OLD)
    for fault in ("faulty-page", "faulty-root"):
        shutil.copytree(APP, f"{fault}/{APP}", symlinks=True); shutil.copy(f"{fault}.jsbundle", f"{fault}/{APP}/main.jsbundle")
        def flow(dev, row, name): row[fault] = maestro(dev, name, fault); row["still"] = "open" if pid(dev) else "GONE"
        try_on(newest, phone, fault, flow, f"{fault}/{APP}")
if part == "offline":
    hosts("127.0.0.1")
    try_on(newest, pad, "no internet")
    try_on(newest, phone, "no internet tour", tour)
    hosts("192.0.2.1")   # an address where nobody ever answers
    try_on(newest, phone, "no answer tour", tour)
    online()

bad = [r for r in rows if "last-version" not in r["on"] and (r["crash reports"] or any(isinstance(v, str) and re.match("GONE|STOPPED", v) for v in r.values()) or r.get("install"))]
print("\n".join(json.dumps(r) for r in rows)); print(f"{len(rows) - len(bad)} of {len(rows)} fine")
json.dump(rows, open(f"shots/table-{part}.json", "w"), indent=1)
sys.exit(1 if bad or not rows else 0)
