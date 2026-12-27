"""EdgeCam Lab: runs the virtual camera, the real nvrd binary and the web console."""
import argparse, json, os, signal, subprocess, tempfile, threading, time
import urllib.error, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import cv2
import numpy as np
from lab.agent import answer
from lab.camera import VirtualCamera

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Lab:
    def __init__(self, nvrd, data, nvr_port, quota_mb=200, encoder="ffmpeg"):
        self.sock = os.path.join(tempfile.mkdtemp(prefix="edgecam-"), "camera.sock")
        self.cmd = [nvrd, "--camera", self.sock, "--data", data, "--port", str(nvr_port),
                    "--quota-mb", str(quota_mb), "--encoder", encoder]
        self.base = f"http://127.0.0.1:{nvr_port}"
        self.camera = VirtualCamera(self.sock)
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

    def jpeg(self):
        with self.open("/api/frame") as r:
            _, w, h = r.readline().split()
            w, h = int(w), int(h)
            yuv = np.frombuffer(r.read(), np.uint8).reshape(h * 3 // 2, w)
        return cv2.imencode(".jpg", cv2.cvtColor(yuv, cv2.COLOR_YUV2BGR_I420), [cv2.IMWRITE_JPEG_QUALITY, 75])[1].tobytes()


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
                if self.path == "/":
                    with open(os.path.join(ROOT, "lab", "index.html"), "rb") as f:
                        self.reply(200, f.read(), "text/html; charset=utf-8")
                elif self.path.startswith("/live.jpg"):
                    self.reply(200, lab.jpeg(), "image/jpeg")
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
            # Requiring JSON forces a CORS preflight, so other sites cannot post here.
            if self.headers.get_content_type() != "application/json":
                return self.reply(415, {"error": "JSON only"})
            try:
                n = int(self.headers.get("Content-Length", 0))
                if not 0 <= n <= 65536:
                    return self.reply(413, {"error": "too large"})
                body = json.loads(self.rfile.read(n) or b"{}")
                if not isinstance(body, dict):
                    raise ValueError("expected an object")
                if self.path == "/lab/spawn":
                    lab.camera.spawn(body.get("kind"))
                elif self.path == "/lab/set":
                    lab.camera.configure(**body)
                elif self.path == "/lab/power":
                    lab.power_on() if body.get("on") else lab.power_cut()
                elif self.path == "/agent":
                    return self.reply(200, answer(str(body.get("q", ""))[:500], lab.fetch))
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
    lab = Lab(a.nvrd, a.data, a.nvr_port, a.quota_mb)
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
