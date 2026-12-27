#include "http.hpp"
#include <algorithm>
#include <arpa/inet.h>
#include <charconv>
#include <chrono>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <sstream>
#include <stdexcept>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>
namespace edgecam {
bool parse_request(const std::string& head, Request& out, std::string& method) {
  std::istringstream in(head);
  std::string target, version, line;
  if (!(in >> method >> target >> version) || target.empty() || target[0] != '/' || version.rfind("HTTP/1.", 0) != 0)
    return false;
  const auto q = target.find('?');
  out.path = target.substr(0, q);
  if (q != std::string::npos) {
    std::istringstream qs(target.substr(q + 1));
    while (std::getline(qs, line, '&')) {
      const auto e = line.find('=');
      if (e != std::string::npos) out.query[line.substr(0, e)] = line.substr(e + 1);
    }
  }
  std::getline(in, line);
  while (std::getline(in, line)) {
    if (!line.empty() && line.back() == '\r') line.pop_back();
    std::string low = line;
    std::transform(low.begin(), low.end(), low.begin(), [](unsigned char c) { return char(std::tolower(c)); });
    if (low.rfind("range:", 0) == 0) {
      const auto s = low.find_first_not_of(' ', 6);
      out.range = s == std::string::npos ? "" : low.substr(s);
    }
  }
  return true;
}
static bool num(const std::string& s, int64_t& v) {
  auto r = std::from_chars(s.data(), s.data() + s.size(), v);
  return !s.empty() && r.ec == std::errc() && r.ptr == s.data() + s.size() && v >= 0;
}
bool parse_range(const std::string& r, int64_t size, int64_t& a, int64_t& b) {
  if (r.rfind("bytes=", 0) != 0 || size <= 0) return false;
  const auto d = r.find('-', 6);
  if (d == std::string::npos) return false;
  const std::string l = r.substr(6, d - 6), h = r.substr(d + 1);
  if (l.empty()) {
    int64_t n;
    if (!num(h, n) || n == 0) return false;
    a = std::max<int64_t>(0, size - n);
    b = size - 1;
    return true;
  }
  if (!num(l, a) || a >= size) return false;
  if (h.empty()) b = size - 1;
  else if (!num(h, b) || b < a) return false;
  b = std::min(b, size - 1);
  return true;
}
HttpServer::HttpServer(int port, Handler h) : handler_(std::move(h)) {
  fd_ = ::socket(AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0);
  int one = 1;
  ::setsockopt(fd_, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
  sockaddr_in a{};
  a.sin_family = AF_INET;
  a.sin_port = htons(uint16_t(port));
  a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  if (::bind(fd_, reinterpret_cast<sockaddr*>(&a), sizeof a) != 0 || ::listen(fd_, 32) != 0) {
    ::close(fd_);
    throw std::runtime_error("cannot listen on port " + std::to_string(port));
  }
  th_ = std::thread([this] { loop(); });
}
HttpServer::~HttpServer() {
  stop_ = true;
  th_.join();
  ::close(fd_);
  while (active_ > 0) std::this_thread::sleep_for(std::chrono::milliseconds(5));
}
void HttpServer::loop() {
  while (!stop_) {
    pollfd p{fd_, POLLIN, 0};
    if (::poll(&p, 1, 200) <= 0) continue;
    const int c = ::accept4(fd_, nullptr, nullptr, SOCK_CLOEXEC);
    if (c < 0) continue;
    if (active_ >= 32) {
      ::close(c);
      continue;
    }
    timeval tv{3, 0};
    ::setsockopt(c, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv);
    ::setsockopt(c, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof tv);
    ++active_;
    std::thread([this, c] {
      try { serve(c); } catch (...) {}
      ::close(c);
      --active_;
    }).detach();
  }
}
static bool send_all(int fd, const char* p, size_t n) {
  while (n) {
    const ssize_t r = ::send(fd, p, n, MSG_NOSIGNAL);
    if (r <= 0) return false;
    p += r;
    n -= size_t(r);
  }
  return true;
}
void HttpServer::serve(int fd) {
  std::string head;
  char buf[4096];
  while (head.find("\r\n\r\n") == std::string::npos) {
    const ssize_t r = ::recv(fd, buf, sizeof buf, 0);
    if (r <= 0 || head.size() > 16384) return;
    head.append(buf, size_t(r));
  }
  Request req;
  std::string method;
  Response res;
  if (!parse_request(head, req, method)) res = {400, "application/json", "{\"error\":\"bad request\"}", ""};
  else if (method != "GET") res = {405, "application/json", "{\"error\":\"GET only\"}", ""};
  else {
    try { res = handler_(req); }
    catch (const std::exception&) { res = {500, "application/json", "{\"error\":\"internal\"}", ""}; }
  }
  int f = -1;
  int64_t size = int64_t(res.body.size()), a = 0, b = size - 1;
  std::string extra;
  if (!res.file.empty()) {
    struct stat st{};
    f = ::open(res.file.c_str(), O_RDONLY | O_CLOEXEC);
    if (f < 0 || ::fstat(f, &st) != 0) {
      if (f >= 0) ::close(f);
      f = -1;
      res = {404, "application/json", "{\"error\":\"not found\"}", ""};
      size = int64_t(res.body.size());
      b = size - 1;
    } else {
      size = st.st_size;
      b = size - 1;
      extra = "Accept-Ranges: bytes\r\n";
      if (!req.range.empty()) {
        if (parse_range(req.range, size, a, b)) {
          res.status = 206;
          extra += "Content-Range: bytes " + std::to_string(a) + "-" + std::to_string(b) + "/" + std::to_string(size) + "\r\n";
        } else {
          ::close(f);
          f = -1;
          res = {416, "application/json", "", ""};
          extra = "Content-Range: bytes */" + std::to_string(size) + "\r\n";
          a = 0;
          b = -1;
        }
      }
    }
  }
  const char* reason = res.status == 200 ? "OK" : res.status == 206 ? "Partial Content" : "Error";
  const std::string h = "HTTP/1.1 " + std::to_string(res.status) + " " + reason + "\r\nContent-Type: " + res.type +
      "\r\nContent-Length: " + std::to_string(b - a + 1) + "\r\nCache-Control: no-store\r\n" + extra + "Connection: close\r\n\r\n";
  bool ok = send_all(fd, h.data(), h.size());
  if (f >= 0) {
    char block[65536];
    int64_t left = b - a + 1;
    while (ok && left > 0) {
      const ssize_t r = ::pread(f, block, size_t(std::min<int64_t>(left, sizeof block)), a);
      if (r <= 0) break;
      ok = send_all(fd, block, size_t(r));
      a += r;
      left -= r;
    }
    ::close(f);
  } else if (ok) {
    send_all(fd, res.body.data(), res.body.size());
  }
}
}  // namespace edgecam
