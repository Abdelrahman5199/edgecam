#pragma once
#include <sys/types.h>
#include <atomic>
#include <condition_variable>
#include <deque>
#include <mutex>
#include <string>
#include <thread>
#include "frame.hpp"
#include "store.hpp"
namespace edgecam {
struct RecorderConfig {
  std::string dir;
  std::string encoder = "ffmpeg";
  int fps = 15;
  int64_t quota_bytes = 200ll << 20;
  size_t max_queue = 90;  // frames; a slow encoder drops, it never blocks capture
};
// Encodes clips on its own thread through an ffmpeg child process. Clips are
// fragmented MP4, so what reached the disk before a power cut stays playable.
class Recorder {
 public:
  Recorder(RecorderConfig c, Store& s);
  ~Recorder();
  void recover();  // call once, before start()
  void start();
  void stop();     // drains the queue
  void begin(int64_t event_id);
  void push(FramePtr f);
  void finish();
  std::string clip_path(int64_t id) const;
  uint64_t dropped() const { return dropped_; }
  uint64_t failures() const { return failures_; }
  int64_t used_bytes() const { return used_; }
 private:
  struct Item { enum Kind { Begin, Data, End } kind; int64_t id; FramePtr frame; };
  void enqueue(Item i);
  void run();
  bool spawn(const Frame& f);
  void write(const Frame& f);
  void close_clip();
  void enforce_quota();
  std::string part_path(int64_t id) const;
  RecorderConfig cfg_;
  Store& store_;
  std::thread th_;
  std::mutex mu_;
  std::condition_variable cv_;
  std::deque<Item> q_;
  bool stopping_ = false;
  std::atomic<uint64_t> dropped_{0}, failures_{0};
  std::atomic<int64_t> used_{0};
  // worker thread only
  int64_t cur_ = 0;
  pid_t pid_ = -1;
  int fd_ = -1, w_ = 0, h_ = 0;
  bool broken_ = false;
};
}  // namespace edgecam
