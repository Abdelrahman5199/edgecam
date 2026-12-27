"""EdgeCam Lab: runs the virtual camera, the real nvrd binary and the web console."""
import argparse, json, math, os, re, signal, subprocess, tempfile, threading, time
import urllib.error, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from lab.camera import VirtualCamera

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


# Detector settings for the race camera; vision_wasm.cpp uses the same values.
RACE = ["--min-area-ppm", "2200", "--absorb-frames", "225", "--ignore-light", "1"]


class Lab:
    def __init__(self, nvrd, data, nvr_port, quota_mb=200, encoder="ffmpeg", external=False, extra=()):
        self.sock = os.path.join(tempfile.mkdtemp(prefix="edgecam-"), "camera.sock")
        self.cmd = [nvrd, "--camera", self.sock, "--data", data, "--port", str(nvr_port),
                    "--quota-mb", str(quota_mb), "--encoder", encoder, *extra]
        self.base = f"http://127.0.0.1:{nvr_port}"
        self.camera = VirtualCamera(self.sock, external)
        self.camera.start()
        self.proc = None
        self.lock = threading.Lock()
        self.power_on()

    def power_on(self):
        with self.lock:
            if self.proc is None or self.proc.poll() is not None:
                self.proc = subprocess.Popen(self.cmd, start_new_session=True)

    def power_cut(self):
        """SIGKILL nvrd and its encoder together: nobody gets to clean up."""
        with self.lock:
            try:
                os.killpg(self.proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            self.proc.wait()

    def shutdown(self):
        with self.lock:
            self.proc.terminate()
            try:
                self.proc.wait(10)
            except subprocess.TimeoutExpired:
                os.killpg(self.proc.pid, signal.SIGKILL)
                self.proc.wait()
        self.camera.running = False
        self.camera.join(5)

    def open(self, path, headers=None):
        return urllib.request.urlopen(urllib.request.Request(self.base + path, headers=headers or {}), timeout=5)

    def fetch(self, path, params=None):
        with self.open(path + ("?" + urllib.parse.urlencode(params) if params else "")) as r:
            return json.load(r)


def make_handler(lab):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def reply(self, code, body, ctype="application/json", extra=None):
            if not isinstance(body, bytes):
                body = json.dumps(body, ensure_ascii=False).encode()
            self.send_response(code)
            for k, v in {"Content-Type": ctype, "Content-Length": len(body), "Cache-Control": "no-store", **(extra or {})}.items():
                self.send_header(k, str(v))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            try:
                name = "/index.html" if self.path == "/" else self.path
                m = re.fullmatch(r"/([a-z0-9-]+\.(html|js))", name)
                if m and os.path.isfile(os.path.join(ROOT, "lab", "web", m[1])):
                    with open(os.path.join(ROOT, "lab", "web", m[1]), "rb") as f:
                        kind = "text/html" if m[2] == "html" else "text/javascript"
                        self.reply(200, f.read(), kind + "; charset=utf-8")
                elif self.path == "/lab/state":
                    self.reply(200, lab.camera.state() | {"power": lab.proc.poll() is None})
                elif self.path.startswith("/api/"):
                    rng = self.headers.get("Range")
                    with lab.open(self.path, {"Range": rng} if rng else {}) as r:
                        keep = {k: r.headers[k] for k in ("Content-Range", "Accept-Ranges") if r.headers[k]}
                        self.reply(r.status, r.read(), r.headers["Content-Type"], keep)
                else:
                    self.reply(404, {"error": "not found"})
            except urllib.error.HTTPError as e:
                self.reply(e.code, {"error": "nvrd error"})
            except (BrokenPipeError, ConnectionResetError):
                pass
            except OSError:
                self.reply(503, {"error": "nvrd is off"})

        def do_POST(self):
            # Neither type is allowed cross-site without a CORS preflight.
            kind = self.headers.get_content_type()
            if kind != ("image/jpeg" if self.path == "/lab/frame" else "application/json"):
                return self.reply(415, {"error": "unsupported type"})
            try:
                n = int(self.headers.get("Content-Length", 0))
                if not 0 <= n <= 1 << 20:
                    return self.reply(413, {"error": "too large"})
                if self.path == "/lab/frame":
                    ts = float(self.headers.get("X-Timestamp", "nan"))
                    if not math.isfinite(ts) or not 0 < ts < 1e14:
                        raise ValueError("bad timestamp")
                    lab.camera.push(self.rfile.read(n), ts)
                    return self.reply(200, {"ok": True})
                body = json.loads(self.rfile.read(n) or b"{}")
                if not isinstance(body, dict):
                    raise ValueError("expected an object")
                if self.path == "/lab/spawn":
                    lab.camera.spawn(body.get("kind"))
                elif self.path == "/lab/set":
                    lab.camera.configure(**body)
                elif self.path == "/lab/power":
                    lab.power_on() if body.get("on") else lab.power_cut()
                else:
                    return self.reply(404, {"error": "not found"})
                self.reply(200, {"ok": True})
            except (ValueError, TypeError) as e:
                self.reply(400, {"error": str(e)})
            except OSError:
                self.reply(503, {"error": "nvrd is off"})
    return Handler


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--nvrd", default=os.path.join(ROOT, "build", "nvrd"))
    ap.add_argument("--data", default=os.path.join(ROOT, "data"))
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--nvr-port", type=int, default=8090)
    ap.add_argument("--quota-mb", type=int, default=200)
    a = ap.parse_args()
    with open(os.path.join(ROOT, "lab", "calib.txt")) as f:
        calib = f.read().strip()
    lab = Lab(a.nvrd, a.data, a.nvr_port, a.quota_mb, external=True, extra=[*RACE, "--calib", calib])
    srv = ThreadingHTTPServer(("127.0.0.1", a.port), make_handler(lab))
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=srv.shutdown).start())
    print(f"EdgeCam Lab: http://127.0.0.1:{a.port}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    lab.shutdown()


if __name__ == "__main__":
    main()
