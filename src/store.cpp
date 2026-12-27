#include "store.hpp"
#include <sqlite3.h>
#include <stdexcept>
namespace edgecam {
namespace {
class Stmt {
 public:
  Stmt(sqlite3* db, const std::string& sql) : db_(db) {
    if (sqlite3_prepare_v2(db, sql.c_str(), -1, &s_, nullptr) != SQLITE_OK) fail();
  }
  ~Stmt() { sqlite3_finalize(s_); }
  Stmt(const Stmt&) = delete;
  Stmt& operator=(const Stmt&) = delete;
  Stmt& bind(int64_t v) { check(sqlite3_bind_int64(s_, ++n_, v)); return *this; }
  Stmt& bind(double v) { check(sqlite3_bind_double(s_, ++n_, v)); return *this; }
  Stmt& bind(const std::string& v) {
    check(sqlite3_bind_text(s_, ++n_, v.c_str(), int(v.size()), SQLITE_TRANSIENT));
    return *this;
  }
  bool step() {
    const int r = sqlite3_step(s_);
    if (r != SQLITE_ROW && r != SQLITE_DONE) fail();
    return r == SQLITE_ROW;
  }
  int64_t i(int c) { return sqlite3_column_int64(s_, c); }
  double d(int c) { return sqlite3_column_double(s_, c); }
  std::string t(int c) {
    auto p = sqlite3_column_text(s_, c);
    return p ? reinterpret_cast<const char*>(p) : "";
  }
 private:
  void check(int r) { if (r != SQLITE_OK) fail(); }
  [[noreturn]] void fail() { throw std::runtime_error(std::string("sqlite: ") + sqlite3_errmsg(db_)); }
  sqlite3* db_;
  sqlite3_stmt* s_ = nullptr;
  int n_ = 0;
};
}  // namespace
Store::Store(const std::string& path) {
  if (sqlite3_open(path.c_str(), &db_) != SQLITE_OK) {
    const std::string e = sqlite3_errmsg(db_);
    sqlite3_close(db_);
    throw std::runtime_error("cannot open " + path + ": " + e);
  }
  sqlite3_busy_timeout(db_, 3000);
  exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;"
       "CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,"
       "start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL DEFAULT 0,"
       "label TEXT NOT NULL DEFAULT 'unknown', clip_status TEXT NOT NULL DEFAULT 'recording',"
       "peak_area REAL NOT NULL DEFAULT 0, clip_bytes INTEGER NOT NULL DEFAULT 0);"
       "CREATE TABLE IF NOT EXISTS passes(id INTEGER PRIMARY KEY AUTOINCREMENT, t_ms INTEGER NOT NULL,"
       "kind TEXT NOT NULL, label TEXT NOT NULL, speed_kmh REAL NOT NULL, direction INTEGER NOT NULL);"
       "CREATE INDEX IF NOT EXISTS passes_t ON passes(t_ms);"
       "CREATE INDEX IF NOT EXISTS events_start ON events(start_ms);");
}
Store::~Store() { sqlite3_close(db_); }
void Store::exec(const char* sql) {
  if (sqlite3_exec(db_, sql, nullptr, nullptr, nullptr) != SQLITE_OK)
    throw std::runtime_error(std::string("sqlite: ") + sqlite3_errmsg(db_));
}
int64_t Store::begin_event(int64_t start_ms, const std::string& label) {
  std::lock_guard<std::mutex> l(mu_);
  Stmt s(db_, "INSERT INTO events(start_ms,label) VALUES(?,?)");
  s.bind(start_ms).bind(label).step();
  return sqlite3_last_insert_rowid(db_);
}
void Store::end_event(int64_t id, int64_t end_ms, const std::string& label, double peak) {
  std::lock_guard<std::mutex> l(mu_);
  Stmt(db_, "UPDATE events SET end_ms=?,label=?,peak_area=? WHERE id=?")
      .bind(end_ms).bind(label).bind(peak).bind(id).step();
}
void Store::set_label(int64_t id, const std::string& label) {
  std::lock_guard<std::mutex> l(mu_);
  Stmt(db_, "UPDATE events SET label=? WHERE id=?").bind(label).bind(id).step();
}
void Store::set_clip(int64_t id, const std::string& status, int64_t bytes) {
  std::lock_guard<std::mutex> l(mu_);
  Stmt(db_, "UPDATE events SET clip_status=?,clip_bytes=? WHERE id=?").bind(status).bind(bytes).bind(id).step();
}
std::vector<Event> Store::select(const std::string& tail, const std::vector<int64_t>& ints, const std::string& label) {
  std::lock_guard<std::mutex> l(mu_);
  Stmt s(db_, "SELECT id,start_ms,end_ms,label,clip_status,peak_area,clip_bytes FROM events " + tail);
  if (!label.empty()) s.bind(label);
  for (auto v : ints) s.bind(v);
  std::vector<Event> out;
  while (s.step()) out.push_back({s.i(0), s.i(1), s.i(2), s.t(3), s.t(4), s.d(5), s.i(6)});
  return out;
}
std::vector<Event> Store::query(const EventQuery& q) {
  return select(std::string("WHERE ") + (q.label.empty() ? "" : "label=? AND ") +
                "start_ms>=? AND start_ms<=? ORDER BY start_ms DESC LIMIT ?",
                {q.since_ms, q.until_ms, q.limit}, q.label);
}
void Store::add_pass(const Pass& p) {
  std::lock_guard<std::mutex> l(mu_);
  Stmt(db_, "INSERT INTO passes(t_ms,kind,label,speed_kmh,direction) VALUES(?,?,?,?,?)")
      .bind(p.t_ms).bind(p.kind).bind(p.label).bind(p.speed_kmh).bind(int64_t(p.direction)).step();
}
std::vector<Pass> Store::passes(int64_t since, int limit) {
  std::lock_guard<std::mutex> l(mu_);
  Stmt s(db_, "SELECT id,t_ms,kind,label,speed_kmh,direction FROM passes WHERE t_ms>=? ORDER BY id DESC LIMIT ?");
  s.bind(since).bind(int64_t(limit));
  std::vector<Pass> out;
  while (s.step()) out.push_back({s.i(0), s.i(1), s.t(2), s.t(3), s.d(4), int(s.i(5))});
  return out;
}
std::vector<Event> Store::unfinished() {
  return select("WHERE end_ms=0 OR clip_status='recording' ORDER BY id", {}, "");
}
std::vector<Event> Store::clips_oldest_first() {
  return select("WHERE clip_status IN ('ready','recovered') ORDER BY start_ms", {}, "");
}
}  // namespace edgecam
