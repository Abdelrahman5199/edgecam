# EdgeCam

A smart-camera network video recorder for embedded Linux, written in C++17, with
a virtual camera that lets you develop and test all of it without a board.

![EdgeCam Lab](docs/console.png)

## What it does

- Captures I420 frames with CRC checks, signal-loss and frozen-image detection
- Detects motion with an adaptive background model that ignores rain, sensor noise and light switches
- Records H.264 clips per event, including the 2 seconds before the motion
- Keeps clips playable after a power cut and recovers them at the next start
- Stores events in SQLite and deletes the oldest clips when the quota is full
- Serves status, events and seekable clips over a loopback HTTP API

## Architecture

```mermaid
flowchart LR
  subgraph Lab [lab/ - Python]
    C[Virtual camera] 
    W[Web console]
    A[Agent]
  end
  subgraph D [nvrd - C++17]
    S[FrameSource] --> M[MotionDetector] --> R[Recorder thread]
    R --> DB[(SQLite)]
    H[HTTP API] --> DB
  end
  C -- Unix socket --> S
  R -- pipe --> F[FFmpeg / x264]
  W --> H
  A --> H
```

`FrameSource` is the hardware boundary. A V4L2 source will plug in there, and
the rest of the service stays the same.

## Run

In the browser: **Code > Codespaces > Create codespace**, wait for the build, then:

```sh
python3 -m lab.server
```

Locally on Debian or Ubuntu:

```sh
sudo apt install g++ cmake ninja-build libsqlite3-dev ffmpeg python3-numpy python3-opencv python3-pytest
cmake -S . -B build -G Ninja && cmake --build build
python3 -m lab.server      # open http://127.0.0.1:8080
```

## Test

```sh
ctest --test-dir build --output-on-failure
python3 -m pytest -q tests
```

The end-to-end tests run the real `nvrd` binary against people and vehicles by
day and night, rain, corrupt frames, a frozen sensor, signal loss, a broken
encoder and a `SIGKILL` power cut in the middle of a recording.

## API

| Endpoint | Returns |
|---|---|
| `GET /api/status` | Health, counters, current detections |
| `GET /api/events?since=&until=&label=&limit=` | Events, newest first (times in ms) |
| `GET /api/clip/<id>` | MP4, supports `Range` |
| `GET /api/frame` | Latest raw frame |

## Known limits

- Person/vehicle labels come from the shape of the moving area, not a neural network.
- The API has no authentication, so it listens on 127.0.0.1 only.
- The power-cut test kills the processes. It does not reproduce loss of the kernel page cache.
- The agent is rule-based and works offline.

## Roadmap

1. V4L2 capture and a virtual V4L2 driver, tested in QEMU
2. Neural object detection with ONNX Runtime
3. RTSP output and MQTT/TLS alerts
4. LLM mode for the agent
5. Yocto image for Raspberry Pi 4
