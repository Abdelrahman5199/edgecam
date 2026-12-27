// Race model: circuit geometry, cars, incidents. No rendering, so Node can test it.
export const HALF = 7;            // half of the road width, metres
export const CCTV = { eye: [0, 11, 34], at: [0, 0.5, -3], fov: 43.7, w: 640, h: 360 };
const CTRL = [[-150, 0], [-50, 0], [50, 0], [150, 0], [215, -30], [225, -95], [170, -130], [100, -105], [40, -130],
  [-20, -175], [-95, -165], [-130, -115], [-200, -100], [-225, -45]];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function buildTrack(n = 900) {
  const raw = [];
  const N = CTRL.length;
  for (let i = 0; i < N; i++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map(k => CTRL[(i + k + N) % N]);
    const m = k => [(c[k] - a[k]) / 2, (d[k] - b[k]) / 2];
    for (let j = 0; j < 100; j++) {
      const t = j / 100, t2 = t * t, t3 = t2 * t;
      raw.push([0, 1].map(k => (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * m(k)[0] + (-2 * t3 + 3 * t2) * c[k] + (t3 - t2) * m(k)[1]));
    }
  }
  const acc = [0];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i], q = raw[(i + 1) % raw.length];
    acc.push(acc[i] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  }
  const len = acc[raw.length], ds = len / n, x = [], z = [];
  for (let i = 0, j = 0; i < n; i++) {
    while (acc[j + 1] < i * ds) j++;
    const f = (i * ds - acc[j]) / (acc[j + 1] - acc[j]), p = raw[j], q = raw[(j + 1) % raw.length];
    x.push(p[0] + (q[0] - p[0]) * f);
    z.push(p[1] + (q[1] - p[1]) * f);
  }
  const at = (a, i) => a[(i % n + n) % n];
  const th = x.map((_, i) => Math.atan2(at(z, i + 1) - at(z, i - 1), at(x, i + 1) - at(x, i - 1)));
  let k = th.map((_, i) => { const d = at(th, i + 1) - at(th, i - 1); return Math.atan2(Math.sin(d), Math.cos(d)) / (2 * ds); });
  const smooth = (a, r) => a.map((_, i) => { let s = 0; for (let j = -r; j <= r; j++) s += at(a, i + j); return s / (2 * r + 1); });
  k = smooth(k, 6);
  const wide = smooth(k, 22), line = smooth(wide.map(v => clamp(v * 420, -4.6, 4.6)), 14);
  const v = k.map(c => Math.min(68, Math.sqrt(21 / Math.max(1e-4, Math.abs(c)))));
  for (let pass = 0; pass < 2; pass++)
    for (let i = 2 * n; i-- > 0;) v[i % n] = Math.min(v[i % n], Math.sqrt(v[(i + 1) % n] ** 2 + 2 * 15 * ds));
  const lerp = (a, s) => { const u = (s / ds % n + n) % n, i = Math.floor(u), f = u - i; return a[i] + (a[(i + 1) % n] - a[i]) * f; };
  const T = { n, ds, len, x, z, th, k, line, v, lerp };
  T.pose = (s, d) => {
    const u = (s / ds % n + n) % n, i = Math.floor(u), f = u - i, j = (i + 1) % n;
    const dt = th[j] - th[i], a = th[i] + Math.atan2(Math.sin(dt), Math.cos(dt)) * f;
    return { x: x[i] + (x[j] - x[i]) * f - Math.sin(a) * d, z: z[i] + (z[j] - z[i]) * f + Math.cos(a) * d, a };
  };
  T.nearest = (px, pz) => { let b = 0, m = 1e9; for (let i = 0; i < n; i++) { const d = (x[i] - px) ** 2 + (z[i] - pz) ** 2; if (d < m) { m = d; b = i; } } return { i: b, d: Math.sqrt(m) }; };
  T.sCam = T.nearest(0, 0).i * ds;     // where the trackside camera looks
  T.sLine = T.sCam - 24;               // start/finish line
  return T;
}

export const TEAMS = [['Falcon', '#c8102e', '#f4f4f2'], ['Nile', '#0b5fb0', '#ffd21f'], ['Atlas', '#f2f2ef', '#d31f26'], ['Sphinx', '#f0a800', '#17181a'],
  ['Comet', '#17181a', '#e8e8e8'], ['Oasis', '#0c8f6a', '#f4f4f2'], ['Titan', '#e85a0c', '#17181a'], ['Delta', '#5b6670', '#f03a2d'], ['Orbit', '#7fc7e8', '#12305c'], ['Vega', '#8c1d4f', '#f5d9e4']];
export const NUMBERS = [7, 22, 11, 44, 5, 63, 88, 31, 16, 99];

export class Race {
  constructor(count = 8, seed = 7) {
    this.track = buildTrack();
    this.seed = seed;
    this.wet = false; this.yellow = false; this.drive = false;
    this.input = { left: false, right: false, brake: false };
    this.person = null;
    this.truth = [];                    // what really passed the camera, for scoring the AI
    this.reset(count);
  }
  rnd() { this.seed = (this.seed * 48271) % 2147483647; return this.seed / 2147483647; }
  reset(count) {
    this.t = 0;
    this.truth = [];
    this.person = null;
    this.cars = Array.from({ length: count }, (_, i) => ({
      i, s: this.track.sLine - 6 - i * 8, d: i % 2 ? 2.6 : -2.6, v: 0, psi: 0, lap: 0, skill: 1 - i * 0.012 + this.rnd() * 0.01,
      brake: false, steer: 0, spin: 0, stopAt: null, hold: 0, lane: 0, roll: 0,
    }));
  }
  gap(a, b) { const L = this.track.len; return ((b - a) % L + L) % L; }
  order() { return [...this.cars].sort((a, b) => b.s - a.s); }
  // The next car far enough away to brake for the camera pulls over and stops there.
  stopCar() {
    if (this.cars.some(c => c.stopAt !== null)) return false;
    const T = this.track, goal = T.sCam + 6;
    const c = this.cars.filter(c => !(this.drive && c.i === 0)).map(c => ({ c, g: this.gap(c.s, goal) })).filter(o => o.g > 150).sort((a, b) => a.g - b.g)[0];
    if (!c) return false;
    c.c.stopAt = c.c.s + c.g;
    c.c.hold = 11;
    return true;
  }
  sendPerson() { if (this.person) return false; this.person = { x: -30, z: 10.3, phase: 0 }; return true; }
  step(dt) {
    const T = this.track, wet = this.wet ? 0.84 : 1;
    this.t += dt;
    if (this.person) { this.person.x += 3.2 * dt; this.person.phase += dt * 9; if (this.person.x > 30) this.person = null; }
    for (const c of this.cars) {
      const player = this.drive && c.i === 0, before = this.gap(T.sCam, c.s + T.len / 2);
      let v = T.lerp(T.v, c.s) * c.skill * wet;
      if (this.yellow) v = Math.min(v, 23);
      let lane = T.lerp(T.line, c.s) + Math.sin(c.i * 2.1) * 0.7;
      if (c.stopAt !== null) {
        const g = c.stopAt - c.s;
        lane = 4.6;
        v = g > 0.4 ? Math.min(v, Math.max(1.5, Math.sqrt(2 * 11 * g) - 3)) : 0;   // -3: the speed controller lags
        if (c.v < 0.3 && g < 3) { c.hold -= dt; if (c.hold <= 0) c.stopAt = null; }
      } else if (!player) {
        for (const o of this.cars) {
          if (o === c) continue;
          const g = this.gap(c.s, o.s);
          if (g > 8 + c.v * 0.9 || c.v < o.v - 3) continue;
          const side = o.d > 0 ? -1 : 1;
          if (Math.abs(c.d - o.d) < 2.7) {
            lane = clamp(o.d + side * 3.4, -5.4, 5.4);
            if (g < 5.5 + Math.max(0, c.v - o.v) * 0.7) v = Math.min(v, Math.max(o.v - 1.5, o.v < 1 && Math.abs(c.d - o.d) > 2.1 ? 12 : 0));
          } else if (Math.abs(lane - o.d) < 2.7) lane = c.d;
        }
      }
      if (player && c.stopAt === null) {
        const turn = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0), off = Math.abs(c.d) > HALF + 0.6;
        c.steer += (turn - c.steer) * Math.min(1, dt * 6);
        const top = off ? 22 : this.wet ? 62 : 70;
        const acc = this.input.brake ? -19 : c.v > top ? -12 : 11 * (1 - c.v / 78);
        c.brake = this.input.brake;
        c.v = Math.max(0, c.v + acc * dt);
        const grip = (this.wet ? 17 : 24) / Math.max(12, c.v);
        const k = T.lerp(T.k, c.s);
        // Mild steering help towards the road direction keeps it drivable on a phone.
        c.psi += (c.steer * Math.min(grip, 1.1) * 1.15 - k * c.v * 0.72 - c.psi * 1.3) * dt;
        c.psi = clamp(c.psi, -0.7, 0.7);
        c.d += c.v * Math.sin(c.psi) * dt;
        if (Math.abs(c.d) > 12.4) { c.d = clamp(c.d, -12.4, 12.4); c.psi *= -0.2; c.v *= 1 - 1.5 * dt; }
      } else {
        const e = v - c.v;
        c.brake = e < -0.8;
        c.v = Math.max(0, c.v + clamp(e * 3, -19, 12 * (1 - c.v / 82)) * dt);
        const dd = clamp((lane - c.d) * 1.6, -5, 5) * Math.min(1, c.v / 12);
        c.d += dd * dt;
        c.psi += (Math.atan2(dd, Math.max(6, c.v)) - c.psi) * Math.min(1, dt * 8);
        c.steer += (clamp(T.lerp(T.k, c.s) * 14, -1, 1) - c.steer) * Math.min(1, dt * 6);
      }
      const k = T.lerp(T.k, c.s);
      c.roll += (clamp(-k * c.v * c.v * 0.0016, -0.04, 0.04) - c.roll) * Math.min(1, dt * 5);
      c.s += c.v * Math.cos(c.psi) / Math.max(0.5, 1 - k * c.d) * dt;
      c.spin += c.v / 0.34 * dt;
      c.lap = Math.floor((c.s - T.sLine) / T.len) + 1;
      const after = this.gap(T.sCam, c.s + T.len / 2);
      if (before < T.len / 2 && after >= T.len / 2 && after - before < 20) this.truth.push({ t: this.t, kmh: c.v * 3.6, car: c.i });
    }
    // Bodies may not overlap.
    for (const a of this.cars) for (const b of this.cars) {
      if (a.i >= b.i) continue;
      const g = this.gap(a.s, b.s), ds = g > T.len / 2 ? g - T.len : g, dd = b.d - a.d;
      if (Math.abs(ds) < 4.7 && Math.abs(dd) < 2.05) {
        const push = (2.05 - Math.abs(dd)) * 0.5 * Math.min(1, dt * 10) * (dd >= 0 ? 1 : -1);
        if (a.stopAt === null) a.d -= push;
        if (b.stopAt === null) b.d += push;
      }
    }
    if (this.truth.length > 400) this.truth.splice(0, 200);
  }
}

// --- small matrix kit (column major) ---
export const V = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  mix: (a, b, t) => a.map((v, i) => v + (b[i] - v) * t),
};
export const M = {
  mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; },
  persp(fov, asp, n, f) { const t = 1 / Math.tan(fov * Math.PI / 360); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); },
  ortho(r, n, f) { return new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]); },
  look(e, at, up = [0, 1, 0]) { const z = V.norm(V.sub(e, at)), x = V.norm(V.cross(up, z)), y = V.cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, e), -V.dot(y, e), -V.dot(z, e), 1]); },
  place(x, y, z, a, roll = 0) { const c = Math.cos(a), s = Math.sin(a), cr = Math.cos(roll), sr = Math.sin(roll); return new Float32Array([c, 0, s, 0, -s * -sr, cr, c * -sr, 0, -s * cr, sr, c * cr, 0, x, y, z, 1]); },
};
export function project(m, p) { const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w]; }
// Four surveyed road points and where the camera sees them: "u,v,x,y" rows.
export function calibration() {
  const m = M.mul(M.persp(CCTV.fov, CCTV.w / CCTV.h, 0.5, 1500), M.look(CCTV.eye, CCTV.at));
  return [[-18, -6], [18, -6], [18, 7], [-18, 7]].map(([x, z]) => { const [a, b] = project(m, [x, 0, z]); return [(a + 1) / 2 * CCTV.w, (1 - b) / 2 * CCTV.h, x, z].map(v => +v.toFixed(3)); });
}
