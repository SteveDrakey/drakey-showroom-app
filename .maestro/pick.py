# the newest iOS that has an iPhone Pro: reads `xcrun simctl list devices available -j`, prints the phone's id
import json, re, sys
found = []
for runtime, phones in json.load(sys.stdin)["devices"].items():
    m = re.search(r"\.iOS-(\d+)-(\d+)(?:-(\d+))?$", runtime)
    for x in phones:
        if m and re.fullmatch(r"iPhone \d+ Pro", x["name"]):
            found.append(([int(n or 0) for n in m.groups()], int(x["name"].split()[1]), x["name"], x["udid"]))
best = max(found)
print(best[2], "iOS", best[0], file=sys.stderr)
print(best[3])
