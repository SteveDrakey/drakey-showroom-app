# the newest iOS that has the kind asked for (an iPhone Pro, unless a pattern is given): reads `xcrun simctl list devices available -j`, prints its id
import json, re, sys
want = sys.argv[1] if len(sys.argv) > 1 else r"iPhone \d+ Pro"
found = []
for runtime, phones in json.load(sys.stdin)["devices"].items():
    m = re.search(r"\.iOS-(\d+)-(\d+)(?:-(\d+))?$", runtime)
    for x in phones:
        if m and re.fullmatch(want, x["name"]):
            found.append(([int(n or 0) for n in m.groups()], x["name"], x["udid"]))
best = max(found, key=lambda f: (f[0], [int(n) for n in re.findall(r"\d+", f[1])]))
print(best[1], "iOS", best[0], file=sys.stderr)
print(best[2])
