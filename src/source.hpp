#pragma once
#include <string>
#include "frame.hpp"
namespace edgecam {
enum class ReadResult { Ok, Corrupt, Disconnected };
// Hardware boundary: a V4L2 implementation replaces SocketSource on a board.
class FrameSource {
 public:
  virtual ~FrameSource() = default;
  virtual bool open() = 0;
  virtual ReadResult read(Frame& out) = 0;
  virtual void close() = 0;
};
class SocketSource : public FrameSource {
 public:
  SocketSource(std::string path, int timeout_ms) : path_(std::move(path)), timeout_ms_(timeout_ms) {}
  ~SocketSource() override { close(); }
  bool open() override;
  ReadResult read(Frame& out) override;
  void close() override;
 private:
  bool read_all(uint8_t* p, size_t n);
  std::string path_;
  int timeout_ms_;
  int fd_ = -1;
};
}  // namespace edgecam
