"""Rooms and everyday objects for the iPhone app, from the website's own code.  python export.py
Writes modules/drakey-3d/ios/Places/*.room, the pickers' pictures (assets/places) and their names (assets/places.json).
Run it again if src/rooms.js or src/props.js changes. Needs: pip install playwright pillow, and three (npm ci in the website's repo)."""
import base64, io, json, os, sys, threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

here = Path(__file__).resolve().parent
app = here.parents[1]
top = Path(os.environ.get('SHOWROOM') or app.parent / 'drakey-showroom')      # the website's repo
three = next(p for p in [Path(a) for a in sys.argv[1:]] + [top / 'node_modules' / 'three'] if p.exists())
out, art = app / 'modules/drakey-3d/ios/Places', app / 'assets/places'

class Files(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        p = path.split('?')[0].lstrip('/')
        root = three.parent if p.startswith('three/') else top if p.startswith('src/') else here
        return str(root / p)
    def log_message(self, *a): pass

server = ThreadingHTTPServer(('127.0.0.1', 0), Files)
threading.Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    page = b.new_page()
    page.on('console', lambda m: m.type == 'error' and print('page:', m.text))
    page.on('pageerror', lambda e: print('page:', e))
    page.goto(f'http://127.0.0.1:{server.server_port}/export.html')
    page.wait_for_function('window.ready', timeout=20000)
    lists = page.evaluate('lists')
    get = "async ([kind, id]) => { const u = await window[kind](id); window.last = u; let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }"
    for kind, items in (('room', lists['rooms']), ('prop', lists['props'])):
        for it in items:
            data = base64.b64decode(page.evaluate(get, [kind, it['id']]))
            (out / f"{it['id']}.room").write_bytes(data)
            look = {'back': '#e8e6e3' if it['id'] == 'studio' else '#1a1b1e', 'zoom': 1.15} if kind == 'room' else {'dir': [-0.35, 0.18, 1]}
            shot = page.evaluate('([w, h, l]) => picture(last, w, h, l)', [480, 480, look])
            im = Image.open(io.BytesIO(base64.b64decode(shot['url'].split(',')[1])))
            im.resize((240, 240), Image.LANCZOS).save(art / f"{it['id']}.webp", quality=84)
            print(f"{kind} {it['id']}: {len(data) / 1e6:.2f} MB, {shot['tris']} triangles, {shot['meshes']} meshes, {shot['units']} units")
    b.close()
(app / 'assets/places.json').write_text(json.dumps(lists, indent=1) + '\n', newline='\n')
