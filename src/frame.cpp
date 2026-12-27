#include "frame.hpp"
#include <array>
#include <cstring>
namespace edgecam {
static uint64_t le(const uint8_t* p, int n) {
  uint64_t v = 0;
  for (int i = n - 1; i >= 0; --i) v = (v << 8) | p[i];
  return v;
}
bool parse_header(const uint8_t* p, Header& h) {
  if (std::memcmp(p, "ECF1", 4) != 0) return false;
  h.width = int(le(p + 4, 2));
  h.height = int(le(p + 6, 2));
  h.seq = uint32_t(le(p + 8, 4));
  h.ts_us = le(p + 16, 8);
  h.length = uint32_t(le(p + 24, 4));
  h.crc = uint32_t(le(p + 28, 4));
  if (h.width < 32 || h.height < 32 || h.width > kMaxWidth || h.height > kMaxHeight) return false;
  if (h.width % 2 || h.height % 2) return false;
  return h.length == uint32_t(h.width) * uint32_t(h.height) * 3 / 2;
}
// Slicing-by-8: CRC of a full frame has to be cheap on small cores.
static std::array<std::array<uint32_t, 256>, 8> make_tables() {
  std::array<std::array<uint32_t, 256>, 8> t{};
  for (uint32_t i = 0; i < 256; ++i) {
    uint32_t c = i;
    for (int k = 0; k < 8; ++k) c = (c & 1) ? 0xEDB88320u ^ (c >> 1) : c >> 1;
    t[0][i] = c;
  }
  for (uint32_t i = 0; i < 256; ++i)
    for (size_t s = 1; s < 8; ++s) t[s][i] = (t[s - 1][i] >> 8) ^ t[0][t[s - 1][i] & 255];
  return t;
}
uint32_t crc32(const uint8_t* p, size_t n) {
  static const auto t = make_tables();
  uint32_t c = 0xFFFFFFFFu;
  for (; n >= 8; n -= 8, p += 8) {
    const uint32_t a = c ^ uint32_t(le(p, 4)), b = uint32_t(le(p + 4, 4));
    c = t[7][a & 255] ^ t[6][(a >> 8) & 255] ^ t[5][(a >> 16) & 255] ^ t[4][a >> 24] ^
        t[3][b & 255] ^ t[2][(b >> 8) & 255] ^ t[1][(b >> 16) & 255] ^ t[0][b >> 24];
  }
  while (n--) c = t[0][(c ^ *p++) & 255] ^ (c >> 8);
  return ~c;
}
}  // namespace edgecam
