#pragma once
#include <atomic>
#include <functional>
#include <map>
#include <string>
#include <thread>
namespace edgecam {
struct Request {
  std::string path, range;
  std::map<std::string, std::string> query;
};
struct Response {
  int status = 200;
  std::string type = "application/json", body, file;  // file wins over body
};
bool parse_request(const std::string& head, Request& out, std::string& method);
// Returns false when the range cannot be satisfied. Ends are inclusive.
bool parse_range(const std::string& range, int64_t size, int64_t& first, int64_t& last);
// Minimal loopback-only, GET-only HTTP/1.1 server with byte ranges.
class HttpServer {
 public:
  using Handler = std::function<Response(const Request&)>;
  HttpServer(int port, Handler h);  // throws std::runtime_error
  ~HttpServer();
 private:
  void loop();
  void serve(int fd);
  Handler handler_;
  int fd_ = -1;
  std::atomic<bool> stop_{false};
  std::atomic<int> active_{0};
  std::thread th_;
};
}  // namespace edgecam
