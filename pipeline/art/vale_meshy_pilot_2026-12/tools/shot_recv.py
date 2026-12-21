"""Local-only receiver for canvas crops posted from the Browser pane (127.0.0.1:8766). POST /<name>.png body=bytes."""
import re
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
OUT = Path(r"C:\Users\TestRun\Claude Claw\forgeflow-games\pipeline\art\vale_meshy_pilot_2026-12\shots")
class H(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*"); self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*"); self.send_header("Access-Control-Allow-Private-Network", "true")
    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()
    def do_POST(self):
        name = re.sub(r"[^A-Za-z0-9_.-]", "", self.path.strip("/"))
        n = int(self.headers.get("Content-Length", 0)); data = self.rfile.read(n)
        (OUT / name).write_bytes(data)
        self.send_response(200); self._cors(); self.end_headers(); self.wfile.write(b"ok")
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", 8766), H).serve_forever()
