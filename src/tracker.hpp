// Multi-object tracking and speed measurement on top of MotionDetector.
#pragma once
#include <array>
#include <cstdint>
#include <deque>
#include <vector>
#include "motion.hpp"
namespace edgecam {
enum class Label : int { Unknown = 0, Person = 1, Vehicle = 2 };
// Shape heuristic, not a neural network: tall = person, wide = vehicle.
Label label_of(const Blob& b);
const char* name_of(Label l);

// Maps image pixels to metres on the flat road surface.
class Homography {
 public:
  // Four "u,v,x,y" correspondences; false when they are degenerate.
  bool set(const std::array<std::array<double, 4>, 4>& pts);
  bool valid() const { return valid_; }
  void map(double u, double v, double& x, double& y) const;
  // True when a ground point lies on or beside the surveyed road.
  bool on_road(double u, double v) const;
 private:
  std::array<double, 8> h_{};
  double y0_ = 0, y1_ = 0;
  bool valid_ = false;
};

struct Track {
  int id = 0;
  Blob box{};
  Label label = Label::Unknown;
  double speed_kmh = -1;  // -1 = not measured
  bool stopped = false;
  bool visible = true;
};
struct TrackEvent {
  enum Kind : int { Pass = 0, Stopped = 1, Person = 2 } kind;
  int track_id;
  Label label;
  double speed_kmh;
  int direction;  // +1 = left to right in the image
  double t_ms;
};
class Tracker {
 public:
  void calibrate(const Homography& h) { h_ = h; }
  std::vector<TrackEvent> update(const std::vector<Blob>& raw, int width, int height, double t_ms);
  std::vector<Track> tracks() const;
  // Ends every track, for example when the camera disconnects.
  std::vector<TrackEvent> flush();
 private:
  struct Sample { double t, x, y; };
  struct State {
    Track pub;
    double cx, cy, vx = 0, vy = 0, first_cx, last_t;
    int hits = 1, missed = 0, best_n = 0;
    double best_speed = -1;
    std::array<int, 3> votes{};
    std::deque<Sample> ground;
    bool person_reported = false;
  };
  void measure(State& s) const;
  std::vector<Blob> prepare(const std::vector<Blob>& in) const;
  void finish(const State& s, std::vector<TrackEvent>& out) const;
  Homography h_;
  std::vector<State> st_;
  int next_ = 1, w_ = 1;
  double stop_x_ = 0, stop_t_ = -1e18;  // last stop reported
  double person_t_ = -1e18;            // last time a person was in view
};
}  // namespace edgecam
