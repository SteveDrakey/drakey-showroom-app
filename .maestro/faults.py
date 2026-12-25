# faults.py page | root | start: puts a mistake in the code on purpose, for .maestro/open.py to see what a person would. Never used for a real build.
import sys
def put(path, *swaps):
    s = open(path, encoding="utf-8").read()
    for a, b in swaps:
        assert s.count(a) == 1, (path, a)
        s = s.replace(a, b)
    open(path, "w", encoding="utf-8").write(s)
OOPS = "throw new Error('Put in on purpose');"
if sys.argv[1] == "page":   # one page that can't be drawn, and a timer that goes wrong on another
    p = "src/app/details/[slug].tsx"; s = open(p, encoding="utf-8").read()
    i = s.index("{\n", s.index("export default function")) + 2
    open(p, "w", encoding="utf-8").write(s[:i] + "  if (Date.now() > 0) " + OOPS + "\n" + s[i:])
    put("src/app/(tabs)/(live)/live.tsx", ("import { useState } from 'react';", "import { useEffect, useState } from 'react';"),
        ("  const [pulling, setPulling] = useState(false);\n", "  const [pulling, setPulling] = useState(false);\n  useEffect(() => { setTimeout(() => { " + OOPS + " }, 1500); }, []);\n"))
elif sys.argv[1] == "start":   # its code can't even start
    open("src/lib/steady.ts", "a", encoding="utf-8").write("\nif (Date.now() > 0) " + OOPS + "\n")
else:   # the whole app can't be drawn, until it's on the list it came with
    put("src/app/_layout.tsx", ("import { isOpen } from '@/lib/steady';", "import { packed } from '@/lib/keys';\nimport { isOpen } from '@/lib/steady';"),
        ("  useEffect(isOpen, []);\n", "  useEffect(isOpen, []);\n  if (!packed.only) " + OOPS + "\n"))
