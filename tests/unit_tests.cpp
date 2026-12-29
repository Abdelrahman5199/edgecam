#include <cmath>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <random>
#include "frame.hpp"
#include "http.hpp"
#include "motion.hpp"
#include "recorder.hpp"
#include "store.hpp"
#include "tracker.hpp"
using namespace edgecam;
static int failed = 0, checks = 0;
#define CHECK(x) do { ++checks; if (!(x)) { ++failed; std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #x); } } while (0)
static Frame scene(int seed, int level, int bx = -1, int bw = 0, int bh = 0) {
  Frame f;
  f.width = 320;
  f.height = 180;
  f.i420.assign(320 * 180 * 3 / 2, 128);
  std::mt19937 rng{unsigned(seed)};
  std::normal_distribution<float> n(0, 5);
  for (int y = 0; y < 180; ++y)
    for (int x = 0; x < 320; ++x) {
      float v = float(level);
      if (bx >= 0 && x >= bx && x < bx + bw && y >= 60 && y < 60 + bh) v = 30;
      f.i420[size_t(y * 320 + x)] = uint8_t(std::min(255.f, std::max(0.f, v + n(rng))));
    }
  return f;
}
int main() {
  CHECK(crc32(reinterpret_cast<const uint8_t*>("123456789"), 9) == 0xCBF43926u);
  uint8_t h[32] = {'E', 'C', 'F', '1'};
  h[4] = 64; h[6] = 32; h[25] = 12;  // 64x32 -> 3072 bytes
  Header hd{};
  CHECK(parse_header(h, hd) && hd.width == 64 && hd.length == 3072);
  h[24] = 1; CHECK(!parse_header(h, hd));
  h[24] = 0; h[0] = 'X'; CHECK(!parse_header(h, hd));

  MotionDetector d;
  int s = 0;
  for (; s < 40; ++s) CHECK(d.process(scene(s, 140)).blobs.empty());
  auto r = d.process(scene(++s, 140, 100, 30, 80));
  CHECK(r.blobs.size() == 1 && label_of(r.blobs[0]) == Label::Person);
  r = d.process(scene(++s, 140, 100, 90, 40));
  CHECK(!r.blobs.empty() && label_of(r.blobs[0]) == Label::Vehicle);
  CHECK(d.process(scene(++s, 125)).blobs.empty());  // exposure drift alone
  Frame half = scene(++s, 140);                      // sudden large change
  for (int y = 0; y < 180; ++y) for (int x = 0; x < 320; ++x) half.i420[size_t(y * 320 + x)] = uint8_t(x);
  CHECK(d.process(half).scene_change);

  {  // someone in view at boot must not leave a lasting ghost
    MotionDetector g;
    int k = 100;
    for (int i = 0; i < 20; ++i) g.process(scene(++k, 140, 100, 30, 80));
    CHECK(!g.process(scene(++k, 140)).blobs.empty());
    for (int i = 0; i < 90; ++i) g.process(scene(++k, 140));
    CHECK(g.process(scene(++k, 140)).blobs.empty());
  }
  {  // a car that stops for 11 s and drives off must not leave a ghost
    MotionConfig mc;
    mc.absorb_frames = 225;
    MotionDetector g(mc);
    int k = 400;
    for (int i = 0; i < 20; ++i) g.process(scene(++k, 140));
    for (int i = 0; i < 165; ++i) CHECK(!g.process(scene(++k, 140, 100, 90, 40)).blobs.empty());
    CHECK(g.process(scene(++k, 140)).blobs.empty());
  }
  int64_t a, b;
  CHECK(parse_range("bytes=0-9", 100, a, b) && a == 0 && b == 9);
  CHECK(parse_range("bytes=90-", 100, a, b) && a == 90 && b == 99);
  CHECK(parse_range("bytes=-10", 100, a, b) && a == 90 && b == 99);
  CHECK(!parse_range("bytes=100-", 100, a, b));
  CHECK(!parse_range("bytes=5-2", 100, a, b));
  CHECK(!parse_range("bytes=x-2", 100, a, b));
  Request q; std::string m;
  CHECK(parse_request("GET /a?x=1&y=2 HTTP/1.1\r\nRange: bytes=0-1\r\n\r\n", q, m) && q.path == "/a" && q.query["y"] == "2" && q.range == "bytes=0-1");
  CHECK(!parse_request("nonsense\r\n\r\n", q, m));

  Store st(":memory:");
  auto id = st.begin_event(1000);
  CHECK(st.unfinished().size() == 1);
  st.end_event(id, 2000, "person", .1);
  st.set_clip(id, "ready", 500);
  CHECK(st.unfinished().empty() && st.clips_oldest_first().size() == 1);
  EventQuery eq; eq.label = "person' OR '1'='1";
  CHECK(st.query(eq).empty());
  eq.label = "person"; CHECK(st.query(eq).size() == 1);
  eq.since_ms = 1001; CHECK(st.query(eq).empty());
  {  // quota: the oldest clips go first, their events stay
    char tmpl[] = "/tmp/edgecam-unit-XXXXXX";
    const std::string dir = mkdtemp(tmpl);
    Store qs(":memory:");
    RecorderConfig rc;
    rc.dir = dir;
    rc.quota_bytes = 2500;
    Recorder rec(rc, qs);
    for (int i = 1; i <= 4; ++i) {
      const auto e = qs.begin_event(i * 1000);
      qs.end_event(e, i * 1000 + 500, "person", .1);
      std::ofstream(rec.clip_path(e)) << std::string(1000, 'x');
      qs.set_clip(e, "ready", 1000);
    }
    rec.recover();
    CHECK(rec.used_bytes() == 2000);
    CHECK(!std::filesystem::exists(rec.clip_path(2)) && std::filesystem::exists(rec.clip_path(3)));
    CHECK(qs.query({}).size() == 4 && qs.clips_oldest_first().front().id == 3);
    std::filesystem::remove_all(dir);
  }
  {  // tracker: 640 px = 64 m, so 0.1 m per pixel
    Homography hg;
    CHECK(hg.set({{{0, 0, 0, 0}, {640, 0, 64, 0}, {640, 360, 64, 36}, {0, 360, 0, 36}}}));
    CHECK(!Homography{}.set({{{0, 0, 0, 0}, {1, 0, 1, 0}, {2, 0, 2, 0}, {3, 0, 3, 0}}}));
    Tracker tr;
    tr.calibrate(hg);
    std::vector<TrackEvent> ev;
    // Two cars side by side, both at 40 px per 1/15 s = 216 km/h, opposite ways.
    for (int i = 0; i < 24; ++i) {
      std::vector<Blob> b;
      const int x = -20 + i * 40;
      if (x > 0 && x < 580) { b.push_back({x, 100, 60, 20, .01}); b.push_back({580 - x, 220, 60, 20, .01}); }
      for (auto& e : tr.update(b, 640, 360, i * 1000.0 / 15)) ev.push_back(e);
    }
    CHECK(ev.size() == 2);
    for (auto& e : ev) CHECK(e.kind == TrackEvent::Pass && e.label == Label::Vehicle && std::fabs(e.speed_kmh - 216) < 1);
    CHECK(ev.size() == 2 && ev[0].direction == -ev[1].direction);
    ev.clear();
    for (int i = 0; i < 40; ++i)  // drives in, then stops
      for (auto& e : tr.update({{std::min(20 + i * 20, 300), 100, 60, 20, .01}}, 640, 360, 5000 + i * 1000.0 / 15)) ev.push_back(e);
    CHECK(ev.size() == 1 && ev[0].kind == TrackEvent::Stopped);
  }
  std::printf("%d checks, %d failed\n", checks, failed);
  return failed != 0;
}
