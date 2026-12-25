# Opens the app on brand new devices (iPads first, newest iOS first) and sees whether it's still running: first time, after going away and back,
# and opened again. Then the first time with no internet. Prints a table, keeps pictures, logs and crash reports in shots/.
import glob, json, os, re, shutil, subprocess, sys, time

APP, ID = "DrakeyShowroom.app", "uk.co.drakey.showroom"
REPORTS = os.path.expanduser("~/Library/Logs/DiagnosticReports")
os.makedirs("shots", exist_ok=True)

def sh(*a, t=300):
    try: return subprocess.run(a, capture_output=True, text=True, timeout=t)
    except subprocess.TimeoutExpired: return subprocess.CompletedProcess(a, 124, "", "took too long")

def sim(*a, t=300): return sh("xcrun", "simctl", *a, t=t)

runtimes = [r for r in json.loads(sim("list", "runtimes", "-j").stdout)["runtimes"] if r["isAvailable"] and r["name"].startswith("iOS")]
runtimes.sort(key=lambda r: [int(n) for n in r["version"].split(".")], reverse=True)
print("iOS here:", [r["version"] for r in runtimes])
WANT = [r"iPad Pro 11.*", r"iPhone \d+ Pro Max", r"iPad mini.*", r"iPad \(.*", r"iPad Air 11.*", r"iPhone \d+e", r"iPhone \d+"]
plan = []
for i, r in enumerate(runtimes):
    kinds = r.get("supportedDeviceTypes", [])
    for w in WANT if i == 0 else WANT[:2]:
        have = [k for k in kinds if re.fullmatch(w, k["name"])]
        if have: plan.append((r, max(have, key=lambda k: [int(n) for n in re.findall(r"\d+", k["name"])])))
plan = plan[:11]

def pid(dev):
    out = sim("spawn", dev, "launchctl", "list", t=60).stdout
    m = re.search(r"^(\S+)\s+\S+\s+UIKitApplication:" + re.escape(ID), out, re.M)
    return m[1] if m and m[1] != "-" else None

def crashes(): return set(glob.glob(REPORTS + "/DrakeyShowroom*") + glob.glob(REPORTS + "/**/DrakeyShowroom*", recursive=True))

rows = []
def try_on(runtime, kind, offline=False):
    name = re.sub(r"\W+", "-", f"{kind['name']}-{runtime['version']}{'-no-internet' if offline else ''}").strip("-")
    dev = sim("create", name, kind["identifier"], runtime["identifier"]).stdout.strip()
    row, before = {"on": name}, crashes()
    try:
        sim("boot", dev); sim("bootstatus", dev, "-b", t=600)
        sim("spawn", dev, "defaults", "write", "-g", "AppleLocale", "-string", "en_US")
        sim("spawn", dev, "defaults", "write", "-g", "AppleLanguages", "-array", "en-US")
        got = sim("install", dev, APP)
        if got.returncode: row["install"] = got.stderr[-200:]
        log = open(f"shots/{name}.txt", "w")
        said = subprocess.Popen(["xcrun", "simctl", "spawn", dev, "log", "stream", "--level", "error", "--style", "compact", "--predicate", 'process == "DrakeyShowroom" OR (process == "SpringBoard" AND eventMessage CONTAINS "drakey")'], stdout=log, stderr=log)
        try:
            for step, wait in (("first", 45), ("back", 12), ("again", 20)):
                if step == "back": sim("launch", dev, "com.apple.Preferences"); time.sleep(6)
                if step == "again": sim("terminate", dev, ID); time.sleep(2)
                was = pid(dev)
                out = sim("launch", dev, ID, t=120)
                time.sleep(wait)
                now = pid(dev)
                row[step] = "open" if now and (step != "back" or now == was) else f"GONE {out.stderr[-120:]}".strip()
                sim("io", dev, "screenshot", f"shots/{name}-{step}.png", t=60)
        finally: said.kill()
    finally:
        new = crashes() - before
        for f in new: shutil.copy(f, "shots/")
        row["crash reports"] = len(new)
        sim("shutdown", dev); sim("delete", dev)
    rows.append(row); print(row, flush=True)

for r, k in plan: try_on(r, k)
sh("sudo", "sh", "-c", "printf '127.0.0.1 print-showcase.drakey.co.uk i.etsystatic.com\\n::1 print-showcase.drakey.co.uk i.etsystatic.com\\n' >> /etc/hosts; dscacheutil -flushcache; killall -HUP mDNSResponder")
for r, k in plan[:2]: try_on(r, k, offline=True)

bad = [r for r in rows if r["crash reports"] or any(r.get(s) != "open" for s in ("first", "back", "again"))]
print("\n".join(json.dumps(r) for r in rows)); print(f"{len(rows) - len(bad)} of {len(rows)} stayed open")
json.dump(rows, open("shots/table.json", "w"), indent=1)
sys.exit(1 if bad else 0)
