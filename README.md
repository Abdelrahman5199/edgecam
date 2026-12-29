# EdgeCam

By **Abdelrahman Kotb** ([@Abdelrahman5199](https://github.com/Abdelrahman5199))

A trackside AI camera for embedded Linux, written in C++17, with a 3D racing
simulator that lets you develop and test all of it without a board.

**[Try it in your browser](https://abdelrahman5199.github.io/edgecam/)**

![EdgeCam race lab](docs/console.png)

The same C++ detector and tracker run in two places: inside `nvrd`, the device
service, and in the browser as WebAssembly.

## What it does

- Captures I420 frames with CRC checks, signal-loss and frozen-image detection
- Tracks cars and measures their speed through a calibrated road plane
- Reports stopped cars and people beside the track, which can raise a yellow flag
- Detects motion with an adaptive background model that ignores rain, sensor noise and light switches
- Records H.264 clips per event, including the 2 seconds before the motion
- Keeps clips playable after a power cut and recovers them at the next start
- Stores events in SQLite and deletes the oldest clips when the quota is full
- Serves status, events and seekable clips over a loopback HTTP API

## Architecture

```mermaid
flowchart LR
  subgraph B [Browser: lab/web]
    G[WebGL2 race] --> V[Trackside view] --> X[C++ vision as WebAssembly]
    X -- yellow flag --> G
  end
  subgraph D [Device: nvrd, C++17]
    S[FrameSource] --> M[MotionDetector] --> K[Tracker] --> DB[(SQLite)]
    M --> R[Recorder thread] --> F[FFmpeg / x264]
    H[HTTP API] --> DB
  end
  V -- JPEG frames --> L[lab/server.py] -- raw frames, Unix socket --> S
  L --> H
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

The page is in Arabic and English. It has five cameras, a drivable car, day,
sunset, night and rain, track incidents, camera faults and a power cut.

## Test

```sh
ctest --test-dir build --output-on-failure   # C++ units
python3 -m pytest -q tests                   # the real nvrd binary, end to end
node --test tests/lab.test.mjs               # race model, WebAssembly, agent
```

`wasm/build.sh` rebuilds `lab/web/vision-wasm.js` with plain clang and lld.

## Measured accuracy

Replays of rendered footage, 22 seconds each, with 8 cars:

| Scene | Cars counted | Actual | Mean speed error |
|---|---|---|---|
| Day | 8 | 8 | about 3 km/h |
| Floodlit night | 8 | 8 | about 3 km/h |

These are from the browser build. In the same night replay, `nvrd` reported 10 cars
instead of 8, and one of those speeds was 282 km/h instead of about 200.

Counting is weaker in rain, in rain at night, and when cars overlap in the image.

## API

| Endpoint | Returns |
|---|---|
| `GET /api/status` | Health, counters, current detections |
| `GET /api/events?since=&until=&label=&limit=` | Events, newest first (times in ms) |
| `GET /api/passes?since=&limit=` | Cars, stops and people, with speed and direction |
| `GET /api/clip/<id>` | MP4, supports `Range` |
| `GET /api/frame` | Latest raw frame |

## Known limits

- Person/vehicle labels come from the shape of the moving area, not a neural network.
- The API has no authentication, so it listens on 127.0.0.1 only.
- The power-cut test kills the processes. It does not reproduce loss of the kernel page cache.
- Speeds are validated against the simulator only, not on a real road.
- The agent is rule-based and works offline.

## Roadmap

1. V4L2 capture and a virtual V4L2 driver, tested in QEMU
2. Neural object detection with ONNX Runtime
3. RTSP output and MQTT/TLS alerts
4. LLM mode for the agent
5. Yocto image for Raspberry Pi 4
