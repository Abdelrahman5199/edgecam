"""Virtual camera: renders a scene and streams it to nvrd over a Unix socket."""
import os, queue, random, socket, struct, threading, time, zlib
import cv2
import numpy as np

W, H, FPS = 640, 360, 15
FAULTS = ("none", "signal_loss", "freeze", "corrupt")
LIGHTS = ("day", "night")
KINDS = ("person", "vehicle")


def background():
    img = np.zeros((H, W, 3), np.uint8)
    img[:150] = np.linspace((225, 190, 150), (235, 215, 190), 150)[:, None]
    img[150:255] = (120, 150, 130)
    img[255:] = (125, 122, 120)
    cv2.rectangle(img, (190, 60), (450, 215), (165, 195, 215), -1)
    cv2.fillPoly(img, [np.array([(170, 62), (320, 12), (470, 62)])], (70, 80, 150))
    cv2.rectangle(img, (295, 125), (345, 215), (60, 90, 130), -1)
    cv2.circle(img, (337, 172), 3, (60, 200, 230), -1)
    for x in (215, 375):
        cv2.rectangle(img, (x, 100), (x + 50, 145), (200, 170, 110), -1)
        cv2.rectangle(img, (x, 100), (x + 50, 145), (240, 240, 240), 2)
    cv2.rectangle(img, (0, 215), (W, 255), (160, 165, 165), -1)
    for x in range(10, W, 90):
        cv2.rectangle(img, (x, 318), (x + 45, 323), (225, 225, 225), -1)
    return img


class Actor:
    def __init__(self, kind, direction=None):
        self.kind = kind
        self.dir = direction or random.choice((-1, 1))
        self.speed = 90 if kind == "person" else 170
        self.half = 25 if kind == "person" else 65
        self.x = float(-self.half if self.dir > 0 else W + self.half)
        self.t = 0.0
        self.color = random.choice(((60, 40, 40), (40, 40, 110), (50, 60, 30)))

    def step(self, dt):
        self.x += self.dir * self.speed * dt
        self.t += dt
        return -self.half - 5 < self.x < W + self.half + 5

    def draw(self, img):
        x = int(self.x)
        if self.kind == "person":
            y = 160
            swing = int(9 * np.sin(self.t * 8))
            for s in (swing, -swing):
                cv2.line(img, (x, y + 58), (x + s, y + 92), (45, 35, 30), 8, cv2.LINE_AA)
            cv2.rectangle(img, (x - 11, y + 18), (x + 11, y + 62), self.color, -1)
            cv2.circle(img, (x, y + 8), 10, (95, 120, 165), -1, cv2.LINE_AA)
        else:
            y = 262
            cv2.rectangle(img, (x - 60, y + 18), (x + 60, y + 44), self.color, -1)
            cv2.fillPoly(img, [np.array([(x - 38, y + 18), (x - 24, y), (x + 24, y), (x + 40, y + 18)])], self.color)
            for wx in (x - 36, x + 36):
                cv2.circle(img, (wx, y + 45), 10, (25, 25, 25), -1, cv2.LINE_AA)


class VirtualCamera(threading.Thread):
    def __init__(self, path, external=False):
        """external: frames come from the 3D page through push(), not from render()."""
        super().__init__(daemon=True)
        self.external, self.inbox = external, queue.Queue(4)
        self.path = path
        self.lock = threading.Lock()
        self.actors, self.log = [], []          # log is the ground truth for tests
        self.light, self.fault = "day", "none"
        self.noise, self.rain, self.auto = 4, False, False
        self.running = True
        self.next_auto = 0.0
        rng = np.random.default_rng(1)
        self.noise_bank = [rng.standard_normal((H * 3 // 2, W)).astype(np.float32) for _ in range(12)]
        self.day = background()

    def push(self, jpeg, ts_ms):
        img = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
        if img is None or img.shape != (H, W, 3):
            raise ValueError("expected a 640x360 JPEG")
        item = (cv2.cvtColor(img, cv2.COLOR_BGR2YUV_I420).tobytes(), int(ts_ms * 1000))
        try:
            self.inbox.put_nowait(item)
        except queue.Full:
            pass  # nvrd is off or behind: a camera drops frames, it never waits

    def spawn(self, kind, direction=None):
        if kind not in KINDS:
            raise ValueError("unknown actor")
        with self.lock:
            self.actors.append(Actor(kind, direction))
            self.log.append({"t_ms": int(time.time() * 1000), "kind": kind})

    def configure(self, **kw):
        checks = {"light": lambda v: v in LIGHTS, "fault": lambda v: v in FAULTS,
                  "noise": lambda v: type(v) is int and 1 <= v <= 20,
                  "rain": lambda v: type(v) is bool, "auto": lambda v: type(v) is bool}
        for k, v in kw.items():
            if k not in checks or not checks[k](v):
                raise ValueError(f"bad setting: {k}")
        with self.lock:
            for k, v in kw.items():
                setattr(self, k, v)

    def state(self):
        with self.lock:
            return {k: getattr(self, k) for k in ("light", "fault", "noise", "rain", "auto")} | {"actors": len(self.actors)}

    def render(self, dt):
        with self.lock:
            self.actors = [a for a in self.actors if a.step(dt)]
            actors, light, noise, rain = list(self.actors), self.light, self.noise, self.rain
        img = self.day.copy()
        for a in actors:
            a.draw(img)
        if rain:
            for _ in range(60):
                x, y = random.randrange(W), random.randrange(H)
                cv2.line(img, (x, y), (x - 2, y + 11), (215, 215, 215), 1)
        yuv = cv2.cvtColor(img, cv2.COLOR_BGR2YUV_I420)
        yuv = yuv.astype(np.float32)
        if light == "night":
            yuv[:H] *= 0.3
            yuv[H:] = 128 + (yuv[H:] - 128) * 0.25
            noise *= 1.5
        n = np.roll(random.choice(self.noise_bank), random.randrange(W), axis=1).copy()
        n[H:] *= 0.3
        yuv += n * noise
        return np.clip(yuv, 0, 255).astype(np.uint8).tobytes()

    def run(self):
        if os.path.exists(self.path):
            os.unlink(self.path)
        srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        srv.bind(self.path)
        os.chmod(self.path, 0o600)
        srv.listen(1)
        srv.settimeout(0.2)
        while self.running:
            try:
                conn, _ = srv.accept()
            except socket.timeout:
                continue
            with conn:
                if self.fault != "signal_loss":
                    conn.settimeout(2)
                    try:
                        self.stream(conn)
                    except OSError:
                        pass
        srv.close()

    def stream(self, conn):
        seq, data = 0, None
        due = time.monotonic()
        while self.running and self.fault != "signal_loss":
            if self.auto and time.monotonic() > self.next_auto:
                self.spawn(random.choice(KINDS))
                self.next_auto = time.monotonic() + random.uniform(10, 18)
            ts = time.time_ns() // 1000
            if self.external:
                try:
                    fresh, ts = self.inbox.get(timeout=0.2)
                except queue.Empty:
                    conn.send(b"")
                    continue
            if data is None or self.fault != "freeze":
                data = fresh if self.external else self.render(1 / FPS)
            crc, payload = zlib.crc32(data), data
            if self.fault == "corrupt" and random.random() < 0.3:
                bad = bytearray(data)
                bad[random.randrange(len(bad))] ^= 0x40
                payload = bytes(bad)
            seq += 1
            conn.sendall(struct.pack("<4sHHIIQII", b"ECF1", W, H, seq, 0, ts, len(data), crc) + payload)
            if self.external:
                continue
            due += 1 / FPS
            delay = due - time.monotonic()
            if delay > 0:
                time.sleep(delay)
            else:
                due = time.monotonic()
