#include "source.hpp"
#include <cerrno>
#include <cstring>
#include <sys/socket.h>
#include <sys/time.h>
#include <sys/un.h>
#include <unistd.h>
namespace edgecam {
bool SocketSource::open() {
  close();
  sockaddr_un a{};
  a.sun_family = AF_UNIX;
  if (path_.size() >= sizeof a.sun_path) return false;
  std::memcpy(a.sun_path, path_.c_str(), path_.size() + 1);
  fd_ = ::socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
  if (fd_ < 0) return false;
  timeval tv{timeout_ms_ / 1000, (timeout_ms_ % 1000) * 1000};
  ::setsockopt(fd_, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv);
  if (::connect(fd_, reinterpret_cast<sockaddr*>(&a), sizeof a) != 0) {
    close();
    return false;
  }
  return true;
}
void SocketSource::close() {
  if (fd_ >= 0) ::close(fd_);
  fd_ = -1;
}
bool SocketSource::read_all(uint8_t* p, size_t n) {
  while (n) {
    const ssize_t r = ::recv(fd_, p, n, 0);
    if (r < 0 && errno == EINTR) continue;
    if (r <= 0) return false;  // closed, or no data within the timeout
    p += r;
    n -= size_t(r);
  }
  return true;
}
ReadResult SocketSource::read(Frame& f) {
  uint8_t raw[kHeaderSize];
  Header h{};
  if (fd_ < 0 || !read_all(raw, sizeof raw)) return ReadResult::Disconnected;
  // A bad header means framing is lost; the caller reconnects to resynchronise.
  if (!parse_header(raw, h)) return ReadResult::Disconnected;
  f.width = h.width;
  f.height = h.height;
  f.seq = h.seq;
  f.ts_us = h.ts_us;
  f.crc = h.crc;
  f.i420.resize(h.length);
  if (!read_all(f.i420.data(), h.length)) return ReadResult::Disconnected;
  return crc32(f.i420.data(), h.length) == h.crc ? ReadResult::Ok : ReadResult::Corrupt;
}
}  // namespace edgecam
