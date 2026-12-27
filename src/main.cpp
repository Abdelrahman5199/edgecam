// nvrd: capture -> motion detection -> event recording -> HTTP API.
#include <algorithm>
#include <atomic>
#include <charconv>
#include <chrono>
#include <csignal>
#include <deque>
#include <filesystem>
#include <iostream>
#include <map>
#include <mutex>
#include <sstream>
#include <thread>
#include "http.hpp"
#include "motion.hpp"
#include "recorder.hpp"
#include "source.hpp"
#include "store.hpp"
#include "tracker.hpp"
using namespace edgecam;
namespace {
std::atomic<bool> g_stop{false};
void on_signal(int) { g_stop = true; }
struct Options {
  std::string camera = "/tmp/edgecam.sock", data = "./data", encoder = "ffmpeg";
  int port = 8090, fps = 15, quota_mb = 200;
  double min_area = MotionConfig{}.min_area;
  int absorb = MotionConfig{}.absorb_frames;
  bool ignore_light = false;
  Homography calib;
};
int to_int(const std::string& s, const std::string& name) {
  int v = 0;
  auto r = std::from_chars(s.data(), s.data() + s.size(), v);
  if (r.ec != std::errc() || r.ptr != s.data() + s.size() || v <= 0) throw std::runtime_error("bad value for " + name);
  return v;
}
// "u,v,x,y;u,v,x,y;u,v,x,y;u,v,x,y": image pixels to metres on the road.
Homography parse_calib(const std::string& s) {
  std::array<std::array<double, 4>, 4> p{};
  std::istringstream in(s);
  for (size_t i = 0; i < 16; ++i) {
    char sep = 0;
    if (!(in >> p[i / 4][i % 4])) throw std::runtime_error("bad --calib");
    if (i < 15 && (!(in >> sep) || sep != (i % 4 == 3 ? ';' : ','))) throw std::runtime_error("bad --calib");
  }
  Homography h;
  if (!h.set(p)) throw std::runtime_error("degenerate --calib");
  return h;
}
Options parse(int argc, char** argv) {
  Options o;
  for (int i = 1; i < argc; i += 2) {
    const std::string k = argv[i];
    if (i + 1 >= argc) throw std::runtime_error("missing value for " + k);
    const std::string v = argv[i + 1];
    if (k == "--camera") o.camera = v;
    else if (k == "--data") o.data = v;
    else if (k == "--encoder") o.encoder = v;
    else if (k == "--port") o.port = to_int(v, k);
    else if (k == "--fps") o.fps = to_int(v, k);
    else if (k == "--calib") o.calib = parse_calib(v);
    else if (k == "--min-area-ppm") o.min_area = to_int(v, k) / 1e6;
    else if (k == "--absorb-frames") o.absorb = std::min(to_int(v, k), 250);
    else if (k == "--ignore-light") o.ignore_light = to_int(v, k) == 1;
    else if (k == "--quota-mb") o.quota_mb = to_int(v, k);
    else throw std::runtime_error("unknown option " + k);
  }
  return o;
}
struct Shared {
  std::mutex mu;
  FramePtr latest;
  std::vector<Track> tracks;
  std::string health = "connecting";
  double fps = 0;
  std::atomic<uint64_t> frames{0}, corrupt{0}, reconnects{0}, scene_changes{0};
  std::atomic<int64_t> event{0};
};
std::string event_json(const Event& e) {
  std::ostringstream o;
  o << "{\"id\":" << e.id << ",\"start_ms\":" << e.start_ms << ",\"end_ms\":" << e.end_ms << ",\"label\":\"" << e.label
    << "\",\"clip_status\":\"" << e.clip_status << "\",\"clip_bytes\":" << e.clip_bytes << ",\"peak_area\":" << e.peak_area << "}";
  return o.str();
}
int64_t qnum(const Request& r, const std::string& k, int64_t def) {
  const auto it = r.query.find(k);
  if (it == r.query.end()) return def;
  int64_t v = def;
  const auto& s = it->second;
  auto x = std::from_chars(s.data(), s.data() + s.size(), v);
  return x.ec == std::errc() && x.ptr == s.data() + s.size() ? v : def;
}
Response handle(const Request& r, Shared& sh, Store& st, Recorder& rec) {
  if (r.path == "/api/status") {
    std::ostringstream o;
    std::lock_guard<std::mutex> l(sh.mu);
    o << "{\"health\":\"" << sh.health << "\",\"fps\":" << sh.fps << ",\"frames\":" << sh.frames << ",\"corrupt\":" << sh.corrupt
      << ",\"reconnects\":" << sh.reconnects << ",\"scene_changes\":" << sh.scene_changes << ",\"event\":" << sh.event
      << ",\"recorder_failures\":" << rec.failures() << ",\"recorder_dropped\":" << rec.dropped()
      << ",\"used_bytes\":" << rec.used_bytes() << ",\"blobs\":[";
    for (size_t i = 0; i < sh.tracks.size(); ++i) {
      const auto& t = sh.tracks[i];
      const auto& b = t.box;
      o << (i ? "," : "") << "{\"x\":" << b.x << ",\"y\":" << b.y << ",\"w\":" << b.w << ",\"h\":" << b.h
        << ",\"id\":" << t.id << ",\"speed_kmh\":" << t.speed_kmh << ",\"stopped\":" << (t.stopped ? "true" : "false")
        << ",\"label\":\"" << name_of(t.label) << "\"}";
    }
    o << "]}";
    return {200, "application/json", o.str(), ""};
  }
  if (r.path == "/api/events") {
    EventQuery q;
    q.since_ms = qnum(r, "since", 0);
    q.until_ms = qnum(r, "until", INT64_MAX);
    q.limit = int(std::clamp<int64_t>(qnum(r, "limit", 100), 1, 1000));
    if (auto it = r.query.find("label"); it != r.query.end()) q.label = it->second;
    std::string o = "[";
    for (const auto& e : st.query(q)) o += (o.size() > 1 ? "," : "") + event_json(e);
    return {200, "application/json", o + "]", ""};
  }
  if (r.path == "/api/passes") {
    std::ostringstream o;
    o << "[";
    bool first = true;
    for (const auto& p : st.passes(qnum(r, "since", 0), int(std::clamp<int64_t>(qnum(r, "limit", 100), 1, 1000)))) {
      o << (first ? "" : ",") << "{\"id\":" << p.id << ",\"t_ms\":" << p.t_ms << ",\"kind\":\"" << p.kind << "\",\"label\":\""
        << p.label << "\",\"speed_kmh\":" << p.speed_kmh << ",\"direction\":" << p.direction << "}";
      first = false;
    }
    return {200, "application/json", o.str() + "]", ""};
  }
  if (r.path.rfind("/api/clip/", 0) == 0) {
    int64_t id = 0;
    const std::string s = r.path.substr(10);
    auto x = std::from_chars(s.data(), s.data() + s.size(), id);
    if (x.ec == std::errc() && x.ptr == s.data() + s.size() && id > 0) return {200, "video/mp4", "", rec.clip_path(id)};
  }
  if (r.path == "/api/frame") {  // raw I420, preceded by "P <w> <h>\n"
    FramePtr f;
    {
      std::lock_guard<std::mutex> l(sh.mu);
      f = sh.latest;
    }
    if (!f) return {503, "application/json", "{\"error\":\"no frame yet\"}", ""};
    std::string b = "P " + std::to_string(f->width) + " " + std::to_string(f->height) + "\n";
    b.append(reinterpret_cast<const char*>(f->i420.data()), f->i420.size());
    return {200, "application/octet-stream", std::move(b), ""};
  }
  return {404, "application/json", "{\"error\":\"not found\"}", ""};
}
void pipeline(const Options& opt, Shared& sh, Store& store, Recorder& rec) {
  SocketSource src(opt.camera, 1500);
  MotionConfig mc;
  mc.min_area = opt.min_area;
  mc.absorb_frames = opt.absorb;
  mc.ignore_light = opt.ignore_light;
  MotionDetector det(mc);
  Tracker tracker;
  tracker.calibrate(opt.calib);
  auto save = [&](const std::vector<TrackEvent>& ev) {
    static const char* kinds[] = {"pass", "stopped", "person"};
    for (const auto& e : ev)
      store.add_pass({0, int64_t(e.t_ms), kinds[int(e.kind)], name_of(e.label), e.speed_kmh, e.direction});
  };
  std::deque<FramePtr> preroll;
  std::map<std::string, int> votes;
  const size_t pre = size_t(opt.fps * 2);
  const int quiet_limit = opt.fps * 2, max_frames = opt.fps * 60;
  int hits = 0, quiet = 0, length = 0, same = 0, backoff = 100;
  int64_t event = 0, last_ms = 0;
  uint32_t last_crc = 0;
  double peak = 0;
  std::string stored_label;
  bool connected = false;
  auto t0 = std::chrono::steady_clock::now();
  int n = 0;
  auto health = [&](const char* h) {
    std::lock_guard<std::mutex> l(sh.mu);
    sh.health = h;
  };
  auto best_label = [&] {
    std::string label = "unknown";
    int best = 0;
    for (auto& [k, v] : votes) if (k != "unknown" && v > best) { best = v; label = k; }
    return label;
  };
  auto end_event = [&] {
    if (!event) return;
    store.end_event(event, last_ms, best_label(), peak);
    rec.finish();
    event = 0;
    sh.event = 0;
  };
  while (!g_stop) {
    if (!connected) {
      if (!src.open()) {
        health("no_signal");
        std::this_thread::sleep_for(std::chrono::milliseconds(backoff));
        backoff = std::min(backoff * 2, 2000);
        continue;
      }
      connected = true;
      ++sh.reconnects;
    }
    auto f = std::make_shared<Frame>();
    const auto r = src.read(*f);
    if (r == ReadResult::Disconnected) {
      src.close();
      connected = false;
      health("no_signal");
      end_event();
      preroll.clear();
      hits = same = 0;
      det = MotionDetector(mc);
      save(tracker.flush());
      std::lock_guard<std::mutex> l(sh.mu);
      sh.tracks.clear();
      sh.fps = 0;
      continue;
    }
    backoff = 100;
    if (r == ReadResult::Corrupt) {
      ++sh.corrupt;
      continue;
    }
    ++sh.frames;
    // Sensor noise makes identical consecutive frames impossible on a live camera.
    same = f->crc == last_crc ? same + 1 : 0;
    last_crc = f->crc;
    const bool frozen = same >= opt.fps * 2;
    health(frozen ? "frozen" : "ok");
    last_ms = int64_t(f->ts_us / 1000);
    auto m = det.process(*f);
    if (m.scene_change) ++sh.scene_changes;
    save(tracker.update(m.blobs, f->width, f->height, double(f->ts_us) / 1000.0));
    const bool motion = !m.blobs.empty();
    if (motion) {
      peak = std::max(peak, m.blobs[0].area);
      // Only bodies fully inside the image have a shape worth voting on.
      for (const auto& t : tracker.tracks()) if (t.label != Label::Unknown) ++votes[name_of(t.label)];
    }
    preroll.push_back(f);
    if (preroll.size() > pre) preroll.pop_front();
    if (!event) {
      hits = motion ? hits + 1 : 0;
      if (hits == 0) { votes.clear(); peak = 0; }
      if (hits >= 4 && !frozen) {
        stored_label = best_label();
        event = store.begin_event(last_ms, stored_label);
        sh.event = event;
        quiet = length = 0;
        rec.begin(event);
        for (auto& p : preroll) rec.push(p);
      }
    } else {
      rec.push(f);
      // Store the label as soon as it is known, so that a power cut keeps it.
      if (const auto now = best_label(); now != stored_label) store.set_label(event, stored_label = now);
      quiet = motion && !frozen ? 0 : quiet + 1;
      if (quiet >= quiet_limit || ++length >= max_frames) { end_event(); hits = 0; votes.clear(); peak = 0; }
    }
    ++n;
    const auto now = std::chrono::steady_clock::now();
    const double dt = std::chrono::duration<double>(now - t0).count();
    std::lock_guard<std::mutex> l(sh.mu);
    sh.latest = f;
    sh.tracks = tracker.tracks();
    if (dt >= 1) { sh.fps = n / dt; n = 0; t0 = now; }
  }
  end_event();
}
}  // namespace
int main(int argc, char** argv) {
  try {
    const Options opt = parse(argc, argv);
    std::signal(SIGPIPE, SIG_IGN);
    std::signal(SIGINT, on_signal);
    std::signal(SIGTERM, on_signal);
    std::filesystem::create_directories(opt.data);
    Store store(opt.data + "/events.db");
    RecorderConfig rc;
    rc.dir = opt.data + "/clips";
    rc.encoder = opt.encoder;
    rc.fps = opt.fps;
    rc.quota_bytes = int64_t(opt.quota_mb) << 20;
    Recorder rec(rc, store);
    rec.recover();
    rec.start();
    Shared sh;
    HttpServer http(opt.port, [&](const Request& r) { return handle(r, sh, store, rec); });
    std::cerr << "nvrd: listening on 127.0.0.1:" << opt.port << "\n";
    pipeline(opt, sh, store, rec);
    rec.stop();
    return 0;
  } catch (const std::exception& e) {
    std::cerr << "nvrd: " << e.what() << "\n";
    return 1;
  }
}
