# Every screen on a pretend iPhone Duo, open and shut, each way up, and half folded: pictures in shots/, for looking at. python3 duo.py [page ...]
# A page is opened by its link, and the phone's folded and turned with the page still there, as somebody would. duo.m does the folding, press.m the few buttons that are pressed.
# Never the printers' cameras: whatever's on the bed is somebody's.
import json, os, re, shutil, subprocess, sys, time

ID = "uk.co.drakey.showroom"
os.makedirs("shots", exist_ok=True)
os.environ["DEVELOPER_DIR"] = subprocess.run(["xcode-select", "-p"], capture_output=True, text=True).stdout.strip()

def sh(*a, t=300):
    try: return subprocess.run(a, capture_output=True, text=True, timeout=t)
    except subprocess.TimeoutExpired: return subprocess.CompletedProcess(a, 124, "", "took too long")
def sim(*a, t=300): return sh("xcrun", "simctl", *a, t=t)

five = "jeddah-tower,burj-khalifa,merdeka-118,shanghai-tower,one-wtc"
PAGES = {
    "browse": "", "list": "list?by=all&of=All%20Models", "types": "list?by=type&of=Skyscrapers", "search": "search", "collection": "saved",
    "model": "model/burj-khalifa", "colours": "model/chrysler-building-colour", "together": f"together?these={five}", "my-shelf": "together?these=merdeka-118,the-shard,one-wtc,burj-khalifa&mine=1",
    "design": "concept/example", "about": "about", "details": "details/burj-khalifa", "cut": "cut/burj-khalifa", "photos": "photos/burj-khalifa",
    "drawings": "drawings/willis-tower-colour", "real": "real/burj-khalifa",
}
# name, how far open, which way up (duo.m)
POSES = [("1-open-sideways", 180, "portrait"), ("2-open-upright", 180, "landscape-left"), ("3-half-sideways", 128, "portrait"), ("3b-half-upright", 128, "landscape-left"), ("4-shut-upright", 0, "portrait"), ("5-shut-sideways", 0, "landscape-left")]

runtimes = [r for r in json.loads(sim("list", "runtimes", "-j").stdout)["runtimes"] if r["isAvailable"] and any("Duo" in k["name"] for k in r.get("supportedDeviceTypes", []))]
r = max(runtimes, key=lambda r: [int(n) for n in r["version"].split(".")])
k = next(k for k in r["supportedDeviceTypes"] if "Duo" in k["name"])
print(k["name"], r["version"])
dev = sim("create", "duo", k["identifier"], r["identifier"]).stdout.strip()
sim("boot", dev, t=900); print(sim("bootstatus", dev, "-b", t=1800).stdout[-200:])
b = sh("clang", "-fobjc-arc", "-framework", "Foundation", "-o", "duo", ".maestro/duo.m"); print(b.stderr[-1500:])
b = sh("xcrun", "-sdk", "iphonesimulator", "clang", "-arch", "arm64", "-mios-simulator-version-min=18.0", "-dynamiclib", "-fobjc-arc", "-framework", "UIKit", "-framework", "Foundation", "-o", "press.dylib", ".maestro/press.m"); print(b.stderr[-1500:])
def install():
    for _ in range(4):
        got = sim("install", dev, "DrakeyShowroom.app", t=900)
        if not sim("get_app_container", dev, ID).returncode: return
        time.sleep(20)
    sys.exit("not installed " + got.stderr)

def pid():
    """What's running, or None. A slow Mac that didn't say isn't an app that's stopped, so it's asked again."""
    for _ in range(4):
        got = sim("spawn", dev, "launchctl", "list", t=90)
        if got.returncode == 0 and got.stdout: break
        print("  (no answer yet:", got.returncode, got.stderr.strip()[:80] + ")")
    m = re.search(r"^(\S+)\s+\S+\s+UIKitApplication:" + re.escape(ID), got.stdout, re.M)
    return m[1] if m and m[1] != "-" else None

REPORTS = os.path.expanduser("~/Library/Logs/DiagnosticReports")
def why():
    """What iOS wrote down about it, when it isn't running."""
    print("  reports:", [f for f in (os.listdir(REPORTS) if os.path.isdir(REPORTS) else []) if "Drakey" in f])
    asks = f'process == "DrakeyShowroom" OR (process IN {{"SpringBoard", "runningboardd", "launchd_sim"}} AND eventMessage CONTAINS "{ID}")'
    print("\n".join("  " + l[:300] for l in sim("spawn", dev, "log", "show", "--last", "4m", "--style", "compact", "--predicate", asks, t=280).stdout.splitlines()[-70:]))

# the very first start, on a phone that's never had it: four times over
firsts = []
for n in range(4):
    install(); said = sim("launch", dev, ID, t=400); time.sleep(40); ok = bool(pid()); firsts.append(ok)
    print("first start", n + 1, "open" if ok else "GONE", "| launch said", said.returncode, (said.stdout + said.stderr).strip()[:200], flush=True)
    if not ok: why()
    sim("terminate", dev, ID); sim("uninstall", dev, ID)
install()
def ask(p, *lines):
    out = sh("xcrun", "lldb", "--batch", "-p", p, *[x for l in lines for x in ("-o", l)], "-o", "detach", t=240); return out.stdout + out.stderr
APP = '(id)[(Class)NSClassFromString(@"UIApplication") sharedApplication]'

now = [None, None]
def pose(fold, way):
    if fold != now[0]:
        if fold and now[0] in (0, None): print(sh("./duo", dev, "180").stderr, end=""); time.sleep(3)   # it only bends from flat
        print(sh("./duo", dev, str(fold)).stderr, end=""); time.sleep(3)
    for _ in range(2): print(sh("./duo", dev, way).stderr, end="")   # one sent while it's still folding gets lost
    now[:] = [fold, way]; time.sleep(4)

screens = None
def picture(name):
    """Of whichever screen's lit: the other one comes out black, and small."""
    global screens
    got = []
    for n in screens or [str(i) for i in range(6)]:
        f = f"shots/{name}@{n}.png"; s = sim("io", dev, "screenshot", f"--display={n}", f, t=60)
        if screens is None: print(n, s.returncode, s.stderr.strip()[-160:], os.path.getsize(f) if os.path.exists(f) else "")
        if os.path.exists(f): got.append((os.path.getsize(f), n, f))
    if screens is None: screens = [n for _, n, _ in got]; print("screens", screens); print(sim("io", dev, "enumerate").stdout[:3000])
    if not got: print("no picture of", name); return
    got.sort(); os.rename(got[-1][2], f"shots/{name}.png")
    for _, _, f in got[:-1]: os.remove(f)

# some models on the shelf and the wish list, a design opened before, and nothing asked about
home = sim("get_app_container", dev, ID, "data").stdout.strip()
box = f"{home}/Library/Application Support/{ID}/RCTAsyncLocalStorage_V1"; os.makedirs(box, exist_ok=True)
json.dump({"owned": json.dumps([{"slug": s} for s in ("merdeka-118", "the-shard", "one-wtc", "burj-khalifa")]), "saved": json.dumps(["willis-tower-colour", "shanghai-tower", "chrysler-building-colour"]), "comment-rules": "yes"}, open(f"{box}/manifest.json", "w"))

def opened(link):
    """What React Native's told when a link comes in to the scene: simctl's own openurl stops to ask first."""
    return (f'expr -l objc -- (void)[(id)[(Class)NSClassFromString(@"NSNotificationCenter") defaultCenter] postNotificationName:(id)@"RCTOpenURLNotification" object:(id)0 userInfo:'
            f'(id)[(Class)NSClassFromString(@"NSDictionary") dictionaryWithObject:(id)@"drakeyshowroom://{link}" forKey:(id)@"url"]]')
def same(a, b):   # to the byte, near enough: another page is never this close
    return all(map(os.path.exists, (a, b))) and abs(os.path.getsize(a) / os.path.getsize(b) - 1) < .004

def press(p, name, along=0):
    """A button on the page, by its name, from inside (press.m), or something dragged along."""
    out = ask(p, f'expr -l objc -- (const char *)((const char *(*)(const char *, double))duoPress)("{name}", (double){along})')
    said = re.search(r'PRESS [^"\n]*', out); print("  " + (said[0] if said else "no press: " + out[-600:]), flush=True); time.sleep(5); return bool(said) and " clear " in said[0]

if os.path.exists("press.dylib"): os.environ["SIMCTL_CHILD_DYLD_INSERT_LIBRARIES"] = os.path.abspath("press.dylib")
only, bad = sys.argv[1:], not all(firsts)
part, parts = map(int, os.environ.get("DUO_PART", "0/1").split("/"))   # which share of the pages: one Mac takes over an hour for them all
mine = [p for i, p in enumerate(PAGES) if (p in only if only else i % parts == part)]
sim("launch", dev, ID, t=400); time.sleep(30)
pose(180, "portrait"); time.sleep(5); picture("0-as-it-opens")
for page in mine:
    link, begun = PAGES[page], time.time(); pose(180, "portrait")
    sim("terminate", dev, ID); time.sleep(1); sim("launch", dev, ID, t=400); time.sleep(12)
    p = pid()
    if not p: print(page, "GONE as it opened"); why(); bad = 1; continue
    said = ask(p, opened(link)) if link else ""
    if link: time.sleep(20)
    for name, fold, way in POSES:
        pose(fold, way); picture(f"{page}-{name}")
        if link and name == POSES[0][0] and same(f"shots/{page}-{name}.png", "shots/0-as-it-opens.png"): print(page, "DIDN'T OPEN", said[-900:]); bad = 1; break
        if page == "browse": print(name, re.findall(r"UIEdgeInsets[^)\n]*|frame = \([^)]*\)", ask(p, f'expr -l objc -O -- (id)[(id)[{APP} connectedScenes] valueForKeyPath:@"windows"]', f'expr -l objc -O -- (id)[(id)[{APP} connectedScenes] valueForKeyPath:@"windows.safeAreaInsets"]'))[:4])
    if page in ("model", "colours", "together", "my-shelf", "design"):   # open, the choices are put away and brought back
        pose(180, "portrait")
        for n, (as_, name, along) in enumerate((("away", "Hide the options", 0), ("dark", "Turn room lights off", 0), ("back", "Show the options", 0), ("slid-away", "divider", -260), ("slid-back", "divider", 260),
                ("to-the-middle", "divider", 150), ("middle-away", "Hide the options", 0), ("middle-back", "Show the options", 0), ("back-to-a-third", "divider", -110)), 6):
            bad |= not press(p, name, along); picture(f"{page}-{n}-{as_}")
        # half folded, it moves off the fold by itself, and flat it's back as it was: a third, then put away, then in the middle and turned round
        pose(128, "portrait"); picture(f"{page}-15-folded"); pose(180, "portrait"); picture(f"{page}-16-flat")
        bad |= not press(p, "Hide the options"); pose(128, "portrait"); picture(f"{page}-17-away-folded"); pose(180, "portrait"); picture(f"{page}-18-away-flat"); bad |= not press(p, "Show the options")
        bad |= not press(p, "divider", 150); pose(180, "landscape-left"); picture(f"{page}-19-middle-turned"); pose(180, "portrait"); picture(f"{page}-20-middle-turned-back")
    ok = pid() == p; bad |= not ok; print(page, "fine" if ok else "GONE", round(time.time() - begun), "s", flush=True)
    if not ok: why()
for f in (os.listdir(REPORTS) if os.path.isdir(REPORTS) else []):
    if "Drakey" in f: shutil.copy(f"{REPORTS}/{f}", "shots")
sim("shutdown", dev)
sys.exit(bool(bad))
