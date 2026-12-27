// Browser build of the same detector and tracker that nvrd runs.
#include <cstdint>
#include <cstdlib>
#include <new>
#include "frame.hpp"
#include "motion.hpp"
#include "tracker.hpp"
using namespace edgecam;
// --- the few runtime pieces a bare wasm32 target does not provide ---
extern "C" unsigned char __heap_base;
namespace {
struct Block { size_t size; Block* next; };
Block* free_list = nullptr;
uintptr_t top = 0;
void* alloc(size_t n) {
  size_t cap = 32;
  while (cap < n) cap *= 2;  // power-of-two classes keep reuse simple
  for (Block** p = &free_list; *p; p = &(*p)->next)
    if ((*p)->size == cap) { Block* b = *p; *p = b->next; return b + 2; }
  if (!top) top = (reinterpret_cast<uintptr_t>(&__heap_base) + 15) & ~uintptr_t(15);
  const uintptr_t end = top + cap + 2 * sizeof(Block);
  const size_t have = __builtin_wasm_memory_size(0) * 65536u;
  if (end > have && __builtin_wasm_memory_grow(0, (end - have + 65535) / 65536) == size_t(-1)) __builtin_trap();
  Block* b = reinterpret_cast<Block*>(top);
  top = end;
  b->size = cap;
  return b + 2;
}
void release(void* p) {
  if (!p) return;
  Block* b = static_cast<Block*>(p) - 2;
  b->next = free_list;
  free_list = b;
}
}  // namespace
void* operator new(size_t n) { return alloc(n); }
void operator delete(void* p) noexcept { release(p); }
void operator delete(void* p, size_t) noexcept { release(p); }
extern "C" {
void* memcpy(void* d, const void* s, size_t n) { auto a = static_cast<char*>(d); auto b = static_cast<const char*>(s); while (n--) *a++ = *b++; return d; }
void* memmove(void* d, const void* s, size_t n) {
  auto a = static_cast<char*>(d); auto b = static_cast<const char*>(s);
  if (a < b) while (n--) *a++ = *b++; else while (n--) a[n] = b[n];
  return d;
}
void* memset(void* d, int c, size_t n) { auto a = static_cast<char*>(d); while (n--) *a++ = char(c); return d; }
int memcmp(const void* x, const void* y, size_t n) {
  auto a = static_cast<const uint8_t*>(x), b = static_cast<const uint8_t*>(y);
  for (; n--; ++a, ++b) if (*a != *b) return *a - *b;
  return 0;
}
int __cxa_atexit(void (*)(void*), void*, void*) { return 0; }
int __cxa_guard_acquire(char* g) { return !*g; }
void __cxa_guard_release(char* g) { *g = 1; }
void* __dso_handle = nullptr;
}
namespace std {
void __throw_length_error(const char*) { __builtin_trap(); }
void __throw_bad_alloc() { __builtin_trap(); }
void __throw_bad_array_new_length() { __builtin_trap(); }
}  // namespace std
// --- exported API ---
namespace {
Frame* frame;
MotionDetector* det;
Tracker* trk;
Homography* hom;
double out[1 + 64 * 9 + 1 + 64 * 5];
double calib[16];
MotionConfig config() {
  MotionConfig c;
  c.min_area = 0.0022;
  c.absorb_frames = 225;
  c.ignore_light = true;
  return c;
}
}  // namespace
#define EXPORT(n) extern "C" __attribute__((export_name(#n)))
EXPORT(init) uint8_t* init(int w, int h) {
  delete frame; delete det; delete trk; delete hom;
  frame = new Frame; det = new MotionDetector(config()); trk = new Tracker; hom = new Homography;
  frame->width = w; frame->height = h;
  frame->i420.resize(size_t(w) * size_t(h) * 3 / 2);
  return frame->i420.data();
}
EXPORT(calib_ptr) double* calib_ptr() { return calib; }
EXPORT(calibrate) int calibrate() {
  std::array<std::array<double, 4>, 4> p;
  for (size_t i = 0; i < 16; ++i) p[i / 4][i % 4] = calib[i];
  const bool ok = hom->set(p);
  if (ok) trk->calibrate(*hom);
  return ok;
}
EXPORT(reset) void reset() { *det = MotionDetector(config()); trk->flush(); }
EXPORT(crc) uint32_t crc() { return crc32(frame->i420.data(), frame->i420.size()); }
// out: n, n*(id,x,y,w,h,label,speed,stopped,votes), m, m*(kind,id,label,speed,direction)
EXPORT(process) double* process(double t_ms) {
  auto m = det->process(*frame);
  auto ev = trk->update(m.blobs, frame->width, frame->height, t_ms);
  auto tr = trk->tracks();
  double* p = out;
  const size_t n = tr.size() < 64 ? tr.size() : 64, k = ev.size() < 64 ? ev.size() : 64;
  *p++ = double(n);
  for (size_t i = 0; i < n; ++i) {
    const auto& t = tr[i];
    const double v[9] = {double(t.id), double(t.box.x), double(t.box.y), double(t.box.w), double(t.box.h),
                         double(int(t.label)), t.speed_kmh, double(t.stopped), 0};
    for (double x : v) *p++ = x;
  }
  *p++ = double(k);
  for (size_t i = 0; i < k; ++i) {
    const auto& e = ev[i];
    const double v[5] = {double(int(e.kind)), double(e.track_id), double(int(e.label)), e.speed_kmh, double(e.direction)};
    for (double x : v) *p++ = x;
  }
  return out;
}
