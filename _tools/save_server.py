"""Tiny local helper for _tools/prep.html: receives the processed portrait PNGs
and writes them to assets/team/<name>.png. Only binds to 127.0.0.1 and only
accepts the four known names. Run: python _tools/save_server.py"""
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'assets' / 'team'
NAMES = {'minh', 'hov', 'ram', 'kruy'}


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', 'http://localhost:8137')
        self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_POST(self):
        name = self.path.strip('/').removeprefix('save/')
        length = int(self.headers.get('Content-Length', 0))
        if name not in NAMES or not 0 < length < 5_000_000:
            self.send_response(400)
            self._cors()
            self.end_headers()
            return
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / f'{name}.png').write_bytes(self.rfile.read(length))
        self.send_response(200)
        self._cors()
        self.end_headers()
        self.wfile.write(b'ok')


HTTPServer(('127.0.0.1', 8138), Handler).serve_forever()
