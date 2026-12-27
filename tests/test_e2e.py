"""End-to-end tests: the real nvrd binary against the virtual camera."""
import json, os, socket, subprocess, sys, time, urllib.request
import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from lab.server import Lab

NVRD = os.environ.get("NVRD", os.path.join(ROOT, "build", "nvrd"))


def wait(fn, timeout=20, what="condition"):
    end = time.time() + timeout
    while time.time() < end:
        try:
            v = fn()
            if v:
                return v
        except OSError:
            pass
        time.sleep(0.1)
    pytest.fail(f"timed out waiting for {what}")


@pytest.fixture
def make(tmp_path):
    labs = []

    def go(**kw):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        lab = Lab(NVRD, str(tmp_path / "data"), port, **kw)
        labs.append(lab)
        wait(lambda: status(lab)["frames"] > 25, what="warm-up")
        return lab
    yield go
    for lab in labs:
        lab.shutdown()


def status(lab):
    return lab.fetch("/api/status")


def events(lab, **q):
    return lab.fetch("/api/events", q or None)


def frames_in(lab, event_id, path):
    with lab.open(f"/api/clip/{event_id}") as r:
        path.write_bytes(r.read())
    out = subprocess.run(["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries",
                          "stream=nb_read_frames,codec_name", "-of", "json", str(path)], capture_output=True, text=True)
    s = json.loads(out.stdout)["streams"][0]
    assert s["codec_name"] == "h264"
    return int(s["nb_read_frames"])


@pytest.mark.parametrize("light", ["day", "night"])
@pytest.mark.parametrize("kind", ["person", "vehicle"])
def test_one_event_with_playable_clip(make, tmp_path, kind, light):
    lab = make()
    if light == "night":
        lab.camera.configure(light="night")
        time.sleep(2.5)
    assert events(lab) == []  # the light switch itself must not alarm
    lab.camera.spawn(kind)
    done = wait(lambda: [e for e in events(lab) if e["clip_status"] == "ready"], 25, "a finished clip")
    assert [e["label"] for e in done] == [kind]
    e = done[0]
    n = frames_in(lab, e["id"], tmp_path / "c.mp4")
    assert abs(n / 15 - (2 + (e["end_ms"] - e["start_ms"]) / 1000)) < 1.0  # includes 2 s pre-roll
    with lab.open(f"/api/clip/{e['id']}", {"Range": "bytes=0-99"}) as r:
        assert r.status == 206 and len(r.read()) == 100


def test_rain_and_noise_do_not_alarm(make):
    lab = make()
    lab.camera.configure(rain=True, noise=10)
    time.sleep(8)
    assert events(lab) == []


def test_corrupt_frames_are_dropped(make):
    lab = make()
    lab.camera.configure(fault="corrupt")
    wait(lambda: status(lab)["corrupt"] > 10)
    s = status(lab)
    assert s["health"] == "ok" and s["reconnects"] == 1
    assert events(lab) == []


def test_freeze_is_detected_and_clears(make):
    lab = make()
    lab.camera.configure(fault="freeze")
    wait(lambda: status(lab)["health"] == "frozen")
    lab.camera.configure(fault="none")
    wait(lambda: status(lab)["health"] == "ok")


def test_signal_loss_closes_event_and_reconnects(make):
    lab = make()
    lab.camera.spawn("person")
    wait(lambda: status(lab)["event"])
    lab.camera.configure(fault="signal_loss")
    wait(lambda: status(lab)["health"] == "no_signal")
    wait(lambda: events(lab)[0]["clip_status"] == "ready")
    lab.camera.configure(fault="none")
    wait(lambda: status(lab)["health"] == "ok")


def test_power_cut_keeps_the_partial_clip(make, tmp_path):
    lab = make()
    lab.camera.spawn("person")
    wait(lambda: status(lab)["event"])
    time.sleep(3)
    lab.power_cut()
    lab.power_on()
    e = wait(lambda: [x for x in events(lab) if x["clip_status"] == "recovered"], what="recovery")[0]
    assert e["label"] == "person"
    assert frames_in(lab, e["id"], tmp_path / "r.mp4") >= 30


def test_broken_encoder_does_not_stop_detection(make):
    lab = make(encoder="false")
    lab.camera.spawn("vehicle")
    wait(lambda: [e for e in events(lab) if e["clip_status"] == "failed" and e["label"] == "vehicle"])
    assert status(lab)["health"] == "ok" and status(lab)["recorder_failures"] == 1


def test_race_mode_measures_speed(tmp_path):
    """Browser frames in, a measured pass out: 20 m/s across the calibrated road."""
    import cv2
    import numpy as np
    from lab.server import RACE
    calib = open(os.path.join(ROOT, "lab", "calib.txt")).read().strip()
    uvxy = np.array([[float(v) for v in p.split(",")] for p in calib.split(";")], np.float32)
    to_px = cv2.getPerspectiveTransform(uvxy[:, 2:].copy(), uvxy[:, :2].copy())
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    lab = Lab(NVRD, str(tmp_path / "data"), port, external=True, extra=[*RACE, "--calib", calib])
    try:
        wait(lambda: lab.fetch("/api/status"), what="nvrd")
        rng = np.random.default_rng(3)
        t0 = time.time() * 1000
        for i in range(90):
            img = np.full((360, 640, 3), 110, np.uint8)
            x = -40 + (i - 25) * 20 / 15
            quad = np.float32([[[x - 2.3, 1], [x + 2.3, 1]]])
            (u0, v), (u1, _) = cv2.perspectiveTransform(quad, to_px)[0]
            if i > 25 and u1 > 0 and u0 < 640:
                cv2.rectangle(img, (int(u0), int(v) - 16), (int(u1), int(v)), (30, 30, 30), -1)
            img = np.clip(img + rng.normal(0, 3, img.shape), 0, 255).astype(np.uint8)
            lab.camera.push(cv2.imencode(".jpg", img)[1].tobytes(), t0 + i * 1000 / 15)
            time.sleep(0.03)
        p = wait(lambda: lab.fetch("/api/passes"), what="a pass")
        assert [e["kind"] for e in p] == ["pass"] and p[0]["direction"] == 1
        assert abs(p[0]["speed_kmh"] - 72) < 4
    finally:
        lab.shutdown()
