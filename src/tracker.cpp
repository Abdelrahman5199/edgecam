#include "tracker.hpp"
#include <algorithm>
#include <cmath>
namespace edgecam {
Label label_of(const Blob& b) {
  if (b.h > b.w * 1.3) return Label::Person;
  if (b.w > b.h * 1.3) return Label::Vehicle;
  return Label::Unknown;
}
const char* name_of(Label l) {
  return l == Label::Person ? "person" : l == Label::Vehicle ? "vehicle" : "unknown";
}
bool Homography::set(const std::array<std::array<double, 4>, 4>& p) {
  valid_ = false;
  double a[8][9] = {};
  for (int i = 0; i < 4; ++i) {
    const double u = p[size_t(i)][0], v = p[size_t(i)][1], x = p[size_t(i)][2], y = p[size_t(i)][3];
    const double r0[9] = {u, v, 1, 0, 0, 0, -u * x, -v * x, x}, r1[9] = {0, 0, 0, u, v, 1, -u * y, -v * y, y};
    for (int k = 0; k < 9; ++k) { a[i * 2][k] = r0[k]; a[i * 2 + 1][k] = r1[k]; }
  }
  for (int c = 0; c < 8; ++c) {
    int best = c;
    for (int r = c + 1; r < 8; ++r) if (std::fabs(a[r][c]) > std::fabs(a[best][c])) best = r;
    if (std::fabs(a[best][c]) < 1e-9) return false;
    for (int k = 0; k < 9; ++k) std::swap(a[c][k], a[best][k]);
    for (int r = 0; r < 8; ++r) {
      if (r == c) continue;
      const double f = a[r][c] / a[c][c];
      for (int k = c; k < 9; ++k) a[r][k] -= f * a[c][k];
    }
  }
  for (int i = 0; i < 8; ++i) h_[size_t(i)] = a[i][8] / a[i][i];
  y0_ = y1_ = p[0][3];
  for (auto& q : p) { y0_ = std::min(y0_, q[3]); y1_ = std::max(y1_, q[3]); }
  return valid_ = true;
}
bool Homography::on_road(double u, double v) const {
  constexpr double kVerge = 7;  // metres
  double x, y;
  map(u, v, x, y);
  return y > y0_ - kVerge && y < y1_ + kVerge;
}
// Drops blobs that do not stand on the road, and joins the fragments of a car
// whose paint partly matches the asphalt.
std::vector<Blob> Tracker::prepare(const std::vector<Blob>& in) const {
  std::vector<Blob> v;
  for (const auto& b : in) if (!h_.valid() || h_.on_road(b.x + b.w / 2.0, b.y + b.h)) v.push_back(b);
  if (!h_.valid()) return v;
  for (size_t i = 0; i < v.size(); ++i)
    for (size_t j = i + 1; j < v.size(); ++j) {
      const Blob a = v[i], b = v[j];
      const int gap = std::max(a.x, b.x) - std::min(a.x + a.w, b.x + b.w);
      const int common = std::min(a.y + a.h, b.y + b.h) - std::max(a.y, b.y);
      const int x = std::min(a.x, b.x), y = std::min(a.y, b.y), r = std::max(a.x + a.w, b.x + b.w), bot = std::max(a.y + a.h, b.y + b.h);
      if (gap > 12 || common * 2 < std::min(a.h, b.h) || r - x > w_ / 7) continue;
      v[i] = Blob{x, y, r - x, bot - y, a.area + b.area};
      v.erase(v.begin() + long(j));
      j = i;  // the joined blob may now reach another fragment
    }
  return v;
}
void Homography::map(double u, double v, double& x, double& y) const {
  const double w = h_[6] * u + h_[7] * v + 1;
  x = (h_[0] * u + h_[1] * v + h_[2]) / w;
  y = (h_[3] * u + h_[4] * v + h_[5]) / w;
}
// Least-squares slope of the ground position over the recent samples.
void Tracker::measure(State& s) const {
  const size_t n = s.ground.size();
  if (!h_.valid() || n < 4) return;
  double mt = 0, mx = 0, my = 0;
  for (auto& g : s.ground) { mt += g.t; mx += g.x; my += g.y; }
  mt /= double(n); mx /= double(n); my /= double(n);
  double tt = 0, tx = 0, ty = 0;
  for (auto& g : s.ground) {
    tt += (g.t - mt) * (g.t - mt);
    tx += (g.t - mt) * (g.x - mx);
    ty += (g.t - mt) * (g.y - my);
  }
  if (tt <= 0) return;
  s.pub.speed_kmh = std::sqrt(tx * tx + ty * ty) / tt * 3600.0;  // m/ms -> km/h
  if (int(n) >= s.best_n && !s.pub.stopped && s.pub.speed_kmh > 6) { s.best_n = int(n); s.best_speed = s.pub.speed_kmh; }
}
void Tracker::finish(const State& s, std::vector<TrackEvent>& out) const {
  const double moved = s.cx - s.first_cx;
  // On a surveyed road, something that never gave a speed was a fragment or spray.
  if (h_.valid() && s.best_speed < 0) return;
  if (s.hits >= 4 && std::fabs(moved) > 0.35 * w_)
    out.push_back({TrackEvent::Pass, s.pub.id, s.pub.label, s.best_speed, moved > 0 ? 1 : -1, s.last_t});
}
std::vector<TrackEvent> Tracker::update(const std::vector<Blob>& raw, int width, int height, double t) {
  std::vector<TrackEvent> out;
  w_ = width;
  const std::vector<Blob> blobs = prepare(raw);
  struct Pair { double d; size_t s, b; };
  std::vector<Pair> pairs;
  for (size_t i = 0; i < st_.size(); ++i) {
    const auto& s = st_[i];
    const double dt = t - s.last_t, px = s.cx + s.vx * dt, py = s.cy + s.vy * dt;
    // A new track has no velocity yet, so it gets a wider gate.
    const double gate = s.hits < 2 ? width * 0.2 : 30 + s.pub.box.w * 0.6 + std::fabs(s.vx * dt) * 0.4;
    for (size_t j = 0; j < blobs.size(); ++j) {
      const auto& b = blobs[j];
      const double dx = b.x + b.w / 2.0 - px, dy = (b.y + b.h / 2.0 - py) * 2;
      const double d = std::sqrt(dx * dx + dy * dy);
      if (d < gate) pairs.push_back({d, i, j});
    }
  }
  std::sort(pairs.begin(), pairs.end(), [](const Pair& a, const Pair& b) { return a.d < b.d; });
  std::vector<uint8_t> su(st_.size()), bu(blobs.size());
  for (const auto& p : pairs) {
    if (su[p.s] || bu[p.b]) continue;
    su[p.s] = bu[p.b] = 1;
    auto& s = st_[p.s];
    const Blob& b = blobs[p.b];
    const double dt = std::max(1.0, t - s.last_t), cx = b.x + b.w / 2.0, cy = b.y + b.h / 2.0;
    const double k = s.hits < 2 ? 1.0 : 0.5;
    s.vx += k * ((cx - s.cx) / dt - s.vx);
    s.vy += k * ((cy - s.cy) / dt - s.vy);
    const double ratio = double(b.w) / std::max(1, s.pub.box.w);
    if (ratio < 0.7 || ratio > 1.4) s.ground.clear();  // merged with, or split from, a neighbour
    s.cx = cx; s.cy = cy; s.last_t = t; s.pub.box = b;
    ++s.hits;
    s.missed = 0;
    // A box cut by the image border has neither a true shape nor a true centre.
    if (b.x > 4 && b.x + b.w < width - 4 && b.y > 4 && b.y + b.h < height - 4) {
      ++s.votes[size_t(label_of(b))];
      if (s.votes[1] + s.votes[2] > 0) s.pub.label = s.votes[1] > s.votes[2] ? Label::Person : Label::Vehicle;
      if (h_.valid()) {
        double x, y;
        // Partly covered cells count as covered: on average half a cell too low.
        h_.map(cx, b.y + b.h - 2, x, y);
        s.ground.push_back({t, x, y});
        while (s.ground.size() > 2 && t - s.ground.front().t > 1000) s.ground.pop_front();
        measure(s);
      }
      const double span = s.ground.empty() ? 0 : t - s.ground.front().t;
      const bool slow = span > 700 && s.pub.speed_kmh >= 0 && s.pub.speed_kmh < 6;
      if (s.pub.label == Label::Vehicle && slow && !s.pub.stopped && std::fabs(cx - s.first_cx) > 0.15 * width) {
        s.pub.stopped = true;
        // Passing traffic can hide a stopped car for a moment; report it once.
        if (t - stop_t_ > 15000 || std::fabs(cx - stop_x_) > 0.1 * width)
          out.push_back({TrackEvent::Stopped, s.pub.id, s.pub.label, 0, s.cx > s.first_cx ? 1 : -1, t});
        stop_t_ = t;
        stop_x_ = cx;
      } else if (s.pub.stopped && s.pub.speed_kmh > 15) {
        s.pub.stopped = false;
      }
      if (!s.person_reported && s.votes[1] >= 6 && s.votes[1] > 2 * s.votes[2] && std::fabs(cx - s.first_cx) > 8) {
        s.person_reported = true;
        if (t - person_t_ > 5000) out.push_back({TrackEvent::Person, s.pub.id, Label::Person, s.pub.speed_kmh, s.cx > s.first_cx ? 1 : -1, t});
      }
    }
  }
  for (auto& s : st_) if (s.person_reported && s.last_t >= t) person_t_ = t;
  std::vector<State> keep;
  for (size_t i = 0; i < st_.size(); ++i) {
    auto& s = st_[i];
    if (!su[i]) ++s.missed;
    s.pub.visible = s.missed == 0;
    if (s.missed > (s.pub.stopped ? 30 : 3)) finish(s, out);
    else keep.push_back(std::move(s));
  }
  st_ = std::move(keep);
  for (size_t j = 0; j < blobs.size(); ++j) {
    if (bu[j]) continue;
    State s;
    s.pub.id = next_++;
    s.pub.box = blobs[j];
    s.cx = s.first_cx = blobs[j].x + blobs[j].w / 2.0;
    s.cy = blobs[j].y + blobs[j].h / 2.0;
    s.last_t = t;
    st_.push_back(std::move(s));
  }
  return out;
}
std::vector<Track> Tracker::tracks() const {
  std::vector<Track> v;
  for (auto& s : st_) if (s.pub.visible) v.push_back(s.pub);
  return v;
}
std::vector<TrackEvent> Tracker::flush() {
  std::vector<TrackEvent> out;
  for (auto& s : st_) finish(s, out);
  st_.clear();
  return out;
}
}  // namespace edgecam
