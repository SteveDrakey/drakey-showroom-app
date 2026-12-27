"""What iOS says about the two swipes back (from the edge, and from anywhere) in the app that's running: on or off, and what each waits for."""
import re, subprocess

def ask(p, *lines):
    out = subprocess.run(["xcrun", "lldb", "--batch", "-p", p, *[x for l in lines for x in ("-o", l)], "-o", "detach"], capture_output=True, text=True, timeout=400)
    return out.stdout + out.stderr

p = subprocess.run(["pgrep", "-f", "DrakeyShowroom.app/DrakeyShowroom"], capture_output=True, text=True).stdout.split()[0]
APP = '(id)[(Class)NSClassFromString(@"UIApplication") sharedApplication]'
tree = ask(p, f'expr -l objc -O -- (id)[(id)[(id)[{APP} valueForKey:@"keyWindow"] valueForKey:@"rootViewController"] _printHierarchy]')
print(tree[-6000:])
navs = re.findall(r"<(\w*Navigation\w*) (0x[0-9a-f]+)>", tree)
for name, at in navs[-4:]:
    for which in ("interactivePopGestureRecognizer", "interactiveContentPopGestureRecognizer"):
        print("==", name, at, which)
        print(ask(p, f"expr -l objc -O -- (id)[(id){at} {which}]", f"expr -l objc -- (int)[(id)[(id){at} {which}] isEnabled]")[-1800:])
