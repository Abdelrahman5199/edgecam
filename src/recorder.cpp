#include "recorder.hpp"
#include <cerrno>
#include <csignal>
#include <cstdio>
#include <fcntl.h>
#include <filesystem>
#include <iostream>
#include <spawn.h>
#include <sys/wait.h>
#include <unistd.h>
#include <vector>
extern char** environ;
namespace fs = std::filesystem;
namespace edgecam {
static int64_t size_of(const std::string& p) {
  std::error_code e;
  const auto n = fs::file_size(p, e);
  return e ? 0 : int64_t(n);
}
Recorder::Recorder(RecorderConfig c, Store& s) : cfg_(std::move(c)), store_(s) { fs::create_directories(cfg_.dir); }
Recorder::~Recorder() { stop(); }
std::string Recorder::clip_path(int64_t id) const { return cfg_.dir + "/" + std::to_string(id) + ".mp4"; }
std::string Recorder::part_path(int64_t id) const { return clip_path(id) + ".part"; }
void Recorder::recover() {
  constexpr int64_t kMinUseful = 2048;  // smaller holds only the MP4 header
  for (const auto& e : store_.unfinished()) {
    if (e.end_ms == 0) store_.end_event(e.id, e.start_ms, e.label, e.peak_area);
    if (e.clip_status != "recording") continue;
    std::error_code ec;
    if (size_of(part_path(e.id)) >= kMinUseful) fs::rename(part_path(e.id), clip_path(e.id), ec);
    const int64_t n = size_of(clip_path(e.id));
    if (n < kMinUseful) fs::remove(part_path(e.id), ec);
    store_.set_clip(e.id, n >= kMinUseful ? "recovered" : "failed", n);
  }
  enforce_quota();
}
void Recorder::start() { th_ = std::thread([this] { run(); }); }
void Recorder::stop() {
  {
    std::lock_guard<std::mutex> l(mu_);
    stopping_ = true;
  }
  cv_.notify_all();
  if (th_.joinable()) th_.join();
}
void Recorder::enqueue(Item i) {
  {
    std::lock_guard<std::mutex> l(mu_);
    if (i.kind == Item::Data && q_.size() >= cfg_.max_queue) {
      ++dropped_;
      return;
    }
    q_.push_back(std::move(i));
  }
  cv_.notify_one();
}
void Recorder::begin(int64_t id) { enqueue({Item::Begin, id, nullptr}); }
void Recorder::push(FramePtr f) { enqueue({Item::Data, 0, std::move(f)}); }
void Recorder::finish() { enqueue({Item::End, 0, nullptr}); }
void Recorder::run() {
  for (;;) {
    Item i;
    {
      std::unique_lock<std::mutex> l(mu_);
      cv_.wait(l, [this] { return stopping_ || !q_.empty(); });
      if (q_.empty()) break;
      i = std::move(q_.front());
      q_.pop_front();
    }
    try {
      if (i.kind == Item::Begin) {
        close_clip();
        cur_ = i.id;
        broken_ = false;
      } else if (i.kind == Item::Data) {
        write(*i.frame);
      } else {
        close_clip();
      }
    } catch (const std::exception& e) {
      std::cerr << "recorder: " << e.what() << "\n";
    }
  }
  try { close_clip(); } catch (const std::exception& e) { std::cerr << "recorder: " << e.what() << "\n"; }
}
bool Recorder::spawn(const Frame& f) {
  int p[2];
  if (::pipe2(p, O_CLOEXEC) != 0) return false;
  const std::string size = std::to_string(f.width) + "x" + std::to_string(f.height), fps = std::to_string(cfg_.fps);
  std::vector<std::string> a{cfg_.encoder, "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo",
    "-pix_fmt", "yuv420p", "-s", size, "-r", fps, "-i", "pipe:0", "-an", "-c:v", "libx264",
    "-preset", "veryfast", "-tune", "zerolatency", "-crf", "26", "-g", fps, "-pix_fmt", "yuv420p",
    "-movflags", "+frag_keyframe+empty_moov+default_base_moof", "-flush_packets", "1", "-f", "mp4", part_path(cur_)};
  std::vector<char*> argv;
  for (auto& s : a) argv.push_back(s.data());
  argv.push_back(nullptr);
  posix_spawn_file_actions_t fa;
  posix_spawn_file_actions_init(&fa);
  posix_spawn_file_actions_adddup2(&fa, p[0], 0);
  posix_spawnattr_t at;
  posix_spawnattr_init(&at);
  sigset_t def, none;
  sigemptyset(&def);
  sigaddset(&def, SIGPIPE);
  sigemptyset(&none);
  posix_spawnattr_setsigdefault(&at, &def);
  posix_spawnattr_setsigmask(&at, &none);
  posix_spawnattr_setflags(&at, POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK);
  const int r = ::posix_spawnp(&pid_, cfg_.encoder.c_str(), &fa, &at, argv.data(), environ);
  posix_spawn_file_actions_destroy(&fa);
  posix_spawnattr_destroy(&at);
  ::close(p[0]);
  if (r != 0) {
    ::close(p[1]);
    pid_ = -1;
    return false;
  }
  fd_ = p[1];
  w_ = f.width;
  h_ = f.height;
  return true;
}
void Recorder::write(const Frame& f) {
  if (!cur_ || broken_) return;
  if (fd_ < 0 && !spawn(f)) {
    broken_ = true;
    return;
  }
  if (f.width != w_ || f.height != h_) return;
  const uint8_t* p = f.i420.data();
  size_t n = f.i420.size();
  while (n) {
    const ssize_t r = ::write(fd_, p, n);
    if (r < 0 && errno == EINTR) continue;
    if (r <= 0) {
      broken_ = true;  // encoder died, for example on a full disk
      return;
    }
    p += r;
    n -= size_t(r);
  }
}
void Recorder::close_clip() {
  if (!cur_) return;
  const int64_t id = cur_;
  cur_ = 0;
  bool ok = !broken_ && fd_ >= 0;
  if (fd_ >= 0) ::close(fd_);
  fd_ = -1;
  if (pid_ > 0) {
    int st = 0;
    while (::waitpid(pid_, &st, 0) < 0 && errno == EINTR) {}
    ok = ok && WIFEXITED(st) && WEXITSTATUS(st) == 0;
    pid_ = -1;
  }
  std::error_code ec;
  if (ok) {
    fs::rename(part_path(id), clip_path(id), ec);
    ok = !ec;
  }
  if (!ok) {
    ++failures_;
    fs::remove(part_path(id), ec);
  }
  store_.set_clip(id, ok ? "ready" : "failed", ok ? size_of(clip_path(id)) : 0);
  enforce_quota();
}
void Recorder::enforce_quota() {
  auto clips = store_.clips_oldest_first();
  int64_t total = 0;
  for (auto& c : clips) total += c.clip_bytes;
  for (auto& c : clips) {
    if (total <= cfg_.quota_bytes) break;
    std::error_code ec;
    fs::remove(clip_path(c.id), ec);
    if (ec) continue;
    store_.set_clip(c.id, "expired", 0);
    total -= c.clip_bytes;
  }
  used_ = total;
}
}  // namespace edgecam
