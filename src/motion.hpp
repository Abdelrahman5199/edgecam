#pragma once
#include <string>
#include <vector>
#include "frame.hpp"
namespace edgecam {
struct Blob {
  int x, y, w, h;  // full-resolution pixels
  double area;     // fraction of the image
};
struct MotionResult {
  std::vector<Blob> blobs;  // largest first
  bool scene_change = false;
  bool warming_up = false;
};
struct MotionConfig {
  int warmup_frames = 12;
  double min_area = 0.003;
  double scene_change_area = 0.45;
  double min_threshold = 9;
  double max_threshold = 30;
  double noise_gain = 6;
  int absorb_frames = 60;  // a still object joins the background after this
};
// Adaptive background subtraction on a 4x4 box-averaged luma plane.
class MotionDetector {
 public:
  explicit MotionDetector(MotionConfig c = {}) : cfg_(c) {}
  MotionResult process(const Frame& f);
 private:
  void reset(const std::vector<float>& img);
  MotionConfig cfg_;
  int w_ = 0, h_ = 0, seen_ = 0;
  std::vector<float> bg_;
  std::vector<uint8_t> age_;  // frames each cell has been foreground in a row
};
// Shape heuristic, not a neural network: tall = person, wide = vehicle.
std::string classify(const Blob& b);
}  // namespace edgecam
