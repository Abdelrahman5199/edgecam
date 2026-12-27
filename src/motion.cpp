#include "motion.hpp"
#include <algorithm>
#include <cmath>
namespace edgecam {
static float median(std::vector<float> v) {
  auto m = v.begin() + long(v.size() / 2);
  std::nth_element(v.begin(), m, v.end());
  return *m;
}
void MotionDetector::reset(const std::vector<float>& img) {
  bg_ = img;
  age_.assign(img.size(), 0);
  seen_ = 1;
}
MotionResult MotionDetector::process(const Frame& f) {
  MotionResult out;
  const int w = f.width / 4, h = f.height / 4;
  std::vector<float> img(size_t(w) * size_t(h));
  for (int y = 0; y < h; ++y)
    for (int x = 0; x < w; ++x) {
      int s = 0;
      for (int j = 0; j < 4; ++j) {
        const uint8_t* p = f.i420.data() + size_t(y * 4 + j) * size_t(f.width) + x * 4;
        s += p[0] + p[1] + p[2] + p[3];
      }
      img[size_t(y * w + x)] = float(s) / 16.f;
    }
  if (w != w_ || h != h_) {
    w_ = w;
    h_ = h;
    seen_ = 0;
  }
  if (seen_ == 0) {
    reset(img);
    out.warming_up = true;
    return out;
  }
  const size_t n = img.size();
  std::vector<float> d(n);
  for (size_t i = 0; i < n; ++i) d[i] = img[i] - bg_[i];
  const float shift = median(d);  // removes global exposure drift
  for (auto& v : d) v = std::fabs(v - shift);
  // Capped, so that a large scene change cannot pass itself off as sensor noise.
  const float thr = float(std::clamp(cfg_.noise_gain * double(median(d)), cfg_.min_threshold, cfg_.max_threshold));
  std::vector<uint8_t> fg(n), grown(n);
  size_t count = 0;
  for (size_t i = 0; i < n; ++i) count += (fg[i] = d[i] > thr);
  const bool warm = seen_ < cfg_.warmup_frames;
  if (!warm && double(count) > cfg_.scene_change_area * double(n)) {
    reset(img);  // lights switched or camera moved: relearn, do not alarm
    out.scene_change = out.warming_up = true;
    return out;
  }
  for (size_t i = 0; i < n; ++i) {
    age_[i] = fg[i] ? uint8_t(std::min(255, age_[i] + 1)) : uint8_t(0);
    const bool still = age_[i] > cfg_.absorb_frames;
    const float a = warm ? 0.3f : still ? 0.15f : fg[i] ? 0.003f : 0.05f;
    bg_[i] += a * (img[i] - bg_[i]);
  }
  ++seen_;
  if (warm) {
    out.warming_up = true;
    return out;
  }
  // Drop isolated pixels (rain, noise), then close one-cell gaps.
  std::vector<uint8_t> clean(n);
  for (int y = 1; y < h - 1; ++y)
    for (int x = 1; x < w - 1; ++x) {
      int c = 0;
      for (int j = -1; j <= 1; ++j)
        for (int i = -1; i <= 1; ++i) c += fg[size_t((y + j) * w + x + i)];
      clean[size_t(y * w + x)] = fg[size_t(y * w + x)] && c >= 6;
    }
  for (int y = 1; y < h - 1; ++y)
    for (int x = 1; x < w - 1; ++x)
      if (clean[size_t(y * w + x)])
        for (int j = -1; j <= 1; ++j)
          for (int i = -1; i <= 1; ++i) grown[size_t((y + j) * w + x + i)] = 1;
  std::vector<int> stack;
  for (int s = 0; s < int(n); ++s) {
    if (!grown[size_t(s)]) continue;
    int x0 = w, y0 = h, x1 = 0, y1 = 0, cells = 0;
    grown[size_t(s)] = 0;
    stack.push_back(s);
    while (!stack.empty()) {
      const int i = stack.back(), x = i % w, y = i / w;
      stack.pop_back();
      ++cells;
      x0 = std::min(x0, x); x1 = std::max(x1, x);
      y0 = std::min(y0, y); y1 = std::max(y1, y);
      for (int yy = std::max(0, y - 1); yy <= std::min(h - 1, y + 1); ++yy)
        for (int xx = std::max(0, x - 1); xx <= std::min(w - 1, x + 1); ++xx)
          if (uint8_t& g = grown[size_t(yy * w + xx)]; g) {
            g = 0;
            stack.push_back(yy * w + xx);
          }
    }
    const double area = double(cells) / double(n);
    if (area >= cfg_.min_area)
      out.blobs.push_back({x0 * 4, y0 * 4, (x1 - x0 + 1) * 4, (y1 - y0 + 1) * 4, area});
  }
  std::sort(out.blobs.begin(), out.blobs.end(), [](auto& a, auto& b) { return a.area > b.area; });
  return out;
}
std::string classify(const Blob& b) {
  if (b.h > b.w * 1.3) return "person";
  if (b.w > b.h * 1.3) return "vehicle";
  return "unknown";
}
}  // namespace edgecam
