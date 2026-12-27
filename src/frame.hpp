// Frame type and the wire format spoken by the (virtual) camera.
#pragma once
#include <cstddef>
#include <cstdint>
#ifndef EDGECAM_WASM  // <memory> pulls in pthreads
#include <memory>
#endif
#include <vector>
namespace edgecam {
struct Frame {
  int width = 0, height = 0;
  uint32_t seq = 0;
  uint64_t ts_us = 0;  // capture time, Unix epoch
  uint32_t crc = 0;
  std::vector<uint8_t> i420;
};
#ifndef EDGECAM_WASM
using FramePtr = std::shared_ptr<const Frame>;
#endif

// 32-byte little-endian header:
// magic[4] width:u16 height:u16 seq:u32 reserved:u32 ts_us:u64 length:u32 crc32:u32
constexpr size_t kHeaderSize = 32;
constexpr int kMaxWidth = 3840, kMaxHeight = 2160;
struct Header {
  int width, height;
  uint32_t seq;
  uint64_t ts_us;
  uint32_t length, crc;
};
bool parse_header(const uint8_t* p, Header& out);  // false when malformed
uint32_t crc32(const uint8_t* data, size_t n);
}  // namespace edgecam
