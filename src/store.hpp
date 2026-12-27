#pragma once
#include <cstdint>
#include <mutex>
#include <string>
#include <vector>
struct sqlite3;
namespace edgecam {
struct Event {
  int64_t id = 0, start_ms = 0, end_ms = 0;  // end_ms 0 = still open
  std::string label, clip_status;            // recording|ready|failed|recovered|expired
  double peak_area = 0;
  int64_t clip_bytes = 0;
};
struct Pass {
  int64_t id = 0, t_ms = 0;
  std::string kind, label;  // kind: pass|stopped|person
  double speed_kmh = -1;    // -1 = not measured
  int direction = 0;
};
struct EventQuery {
  int64_t since_ms = 0, until_ms = INT64_MAX;
  std::string label;
  int limit = 100;
};
class Store {
 public:
  explicit Store(const std::string& path);  // throws std::runtime_error
  ~Store();
  Store(const Store&) = delete;
  Store& operator=(const Store&) = delete;
  int64_t begin_event(int64_t start_ms, const std::string& label = "unknown");
  void end_event(int64_t id, int64_t end_ms, const std::string& label, double peak);
  void set_label(int64_t id, const std::string& label);
  void set_clip(int64_t id, const std::string& status, int64_t bytes);
  std::vector<Event> query(const EventQuery& q);
  void add_pass(const Pass& p);
  std::vector<Pass> passes(int64_t since_ms, int limit);  // newest first
  std::vector<Event> unfinished();       // left behind by a power cut
  std::vector<Event> clips_oldest_first();
 private:
  std::vector<Event> select(const std::string& tail, const std::vector<int64_t>& ints, const std::string& label);
  void exec(const char* sql);
  sqlite3* db_ = nullptr;
  std::mutex mu_;
};
}  // namespace edgecam
