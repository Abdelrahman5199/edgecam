// Procedural geometry. Vertex: position 3f, normal 3f, colour 4u8, material 1f (32 bytes).
import { HALF, V } from './sim.js';
export const MAT = { matte: 0, asphalt: 1, grass: 2, paint: 3, glass: 4, lamp: 5, tail: 6, crowd: 7, leaf: 8, metal: 9, sign: 10, flood: 11, tyre: 12, hill: 13 };
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

export class Mesh {
  constructor() { this.v = []; this.i = []; }
  vert(p, n, c, m, a = 255) { this.v.push([p, n, c, m, a]); return this.v.length - 1; }
  quad(a, b, c, d, col, m, uv = null) {
    const n = V.norm(V.cross(V.sub(b, a), V.sub(d, a)));
    const cs = uv ? [[uv[0], uv[3]], [uv[2], uv[3]], [uv[2], uv[1]], [uv[0], uv[1]]].map(p => [p[0] * 255, p[1] * 255, 0]) : [col, col, col, col];
    const k = [a, b, c, d].map((p, i) => this.vert(p, n, cs[i], m));
    this.i.push(k[0], k[1], k[2], k[0], k[2], k[3]);
  }
  // Box with its own frame: centre, half sizes, rotation about y.
  box(c, h, col, m, a = 0) {
    const ca = Math.cos(a), sa = Math.sin(a), P = (x, y, z) => [c[0] + x * h[0] * ca - z * h[2] * sa, c[1] + y * h[1], c[2] + x * h[0] * sa + z * h[2] * ca];
    for (const f of [[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]],
      [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]]) this.quad(...f.map(p => P(...p)), col, m);
  }
  // Skin over rings of equal length, with smooth normals.
  loft(rings, col, m, closed = true) {
    const R = rings.length, N = rings[0].length, base = this.v.length, n = Array.from({ length: R * N }, () => [0, 0, 0]);
    const tri = [];
    for (let r = 0; r < R - 1; r++) for (let k = 0; k < (closed ? N : N - 1); k++) {
      const a = r * N + k, b = r * N + (k + 1) % N, c = a + N, d = b + N;
      tri.push([a, b, d], [a, d, c]);
    }
    const p = rings.flat();
    for (const [a, b, c] of tri) { const f = V.cross(V.sub(p[b], p[a]), V.sub(p[c], p[a])); for (const q of [a, b, c]) n[q] = V.add(n[q], f); }
    p.forEach((q, i) => this.vert(q, V.norm(n[i]), typeof col === 'function' ? col(q) : col, m));
    for (const t of tri) this.i.push(...t.map(q => q + base));
  }
  ball(c, r, col, m, seg = 8, bump = 0, rnd = Math.random) {
    const rings = [];
    for (let i = 0; i <= seg / 2 + 1; i++) {
      const a = Math.PI * i / (seg / 2 + 1), ring = [];
      for (let k = 0; k < seg; k++) {
        const b = 2 * Math.PI * k / seg, w = 1 + (rnd() - 0.5) * bump;
        ring.push([c[0] + r[0] * Math.sin(a) * Math.cos(b) * w, c[1] + r[1] * Math.cos(a) * w, c[2] + r[2] * Math.sin(a) * Math.sin(b) * w]);
      }
      rings.push(ring);
    }
    this.loft(rings, col, m);
  }
  tube(a, b, ra, rb, col, m, seg = 8) {
    const ax = V.norm(V.sub(b, a)), u = V.norm(V.cross(ax, Math.abs(ax[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), w = V.cross(ax, u);
    const ring = (c, r) => Array.from({ length: seg }, (_, k) => { const t = 2 * Math.PI * k / seg; return V.add(c, V.add(V.mul(u, r * Math.cos(t)), V.mul(w, r * Math.sin(t)))); });
    this.loft([ring(a, ra), ring(b, rb)], col, m);
  }
  pack() {
    const buf = new ArrayBuffer(this.v.length * 32), f = new Float32Array(buf), u = new Uint8Array(buf);
    this.v.forEach(([p, n, c, m, a], i) => { f.set(p, i * 8); f.set(n, i * 8 + 3); u.set([...c.map(x => Math.max(0, Math.min(255, x))), a], i * 32 + 24); f[i * 8 + 7] = m; });
    return { vertices: buf, indices: new Uint32Array(this.i), count: this.i.length };
  }
}

export function carMeshes() {
  const body = new Mesh(), P = MAT.paint, shell = [220, 220, 220];
  const st = [[-2.3, .5, .42, .7], [-2.27, .84, .34, .84], [-2.1, .93, .25, .91], [-1.75, .985, .19, .945], [-1.35, 1, .17, .94], [-.9, .965, .15, .885], [-.3, .945, .14, .85], [.3, .945, .14, .825], [.8, .965, .14, .81],
    [1.2, .99, .15, .8], [1.55, .985, .15, .755], [1.85, .95, .16, .69], [2.1, .87, .17, .6], [2.25, .72, .19, .5], [2.31, .45, .24, .41]];
  const prof = [[0, 0], [.86, 0], [.95, .1], [.99, .3], [1, .55], [.975, .78], [.9, .93], [.72, 1], [.4, .99], [0, .985]];
  const ring = (x, f) => { const half = prof.map(f); return [...half, ...half.slice(1, -1).reverse().map(([y, z]) => [y, -z])].map(([y, z]) => [x, y, z]); };
  // Wheel-arch haunches rise out of the bonnet and rear deck.
  const haunch = x => .085 * Math.exp(-(((x - 1.38) / .42) ** 2)) + .05 * Math.exp(-(((x + 1.38) / .5) ** 2));
  body.loft(st.map(([x, w, a, b]) => ring(x, ([z, y]) => [a + (b - a) * y + (y > .5 && z > .3 ? haunch(x) * Math.min(1, (z - .3) / .4) : 0), z * w])), shell, P);
  // Cabin
  const cab = [[-1.95, .5, .3, .9, .91], [-1.5, .7, .46, .88, 1.05], [-1.0, .79, .56, .86, 1.185], [-.5, .82, .6, .84, 1.24], [-.05, .82, .6, .82, 1.225], [.4, .8, .56, .8, 1.09], [.85, .75, .52, .79, .9], [1.1, .68, .48, .78, .8]];
  body.loft(cab.map(([x, wb, wr, yb, yr]) => {
    const h = [[yb - .06, wb], [yb + (yr - yb) * .5, wb + (wr - wb) * .42], [yr - .035, wr], [yr, wr * .82], [yr + .012, wr * .4], [yr + .015, 0]];
    return [...h, ...h.slice(0, -1).reverse().map(([y, z]) => [y, -z])].map(([y, z]) => [x, y, z]);
  }), [12, 14, 18], MAT.glass, false);
  const dark = [22, 23, 25];
  body.box([-2.02, 1.3, 0], [.17, .018, .92], shell, P);
  for (const s of [-1, 1]) {
    body.box([-2.02, 1.2, s * .92], [.22, .12, .012], dark, MAT.metal);
    body.box([-2.0, 1.08, s * .45], [.05, .21, .015], dark, MAT.metal);
    body.ball([.6, .97, s * .93], [.07, .055, .1], shell, P, 8);
    body.box([.64, .92, s * .84], [.03, .015, .08], dark, MAT.metal);
    body.box([0, .17, s * .95], [1.05, .035, .06], dark, MAT.metal);
    body.ball([1.98, .565, s * .62], [.2, .055, .17], [255, 250, 235], MAT.lamp, 10);
    body.box([-2.285, .73, s * .52], [.03, .035, .28], [255, 20, 12], MAT.tail);
    for (const x of [-1.38, 1.38]) body.tube([x, .335, s * .9], [x, .335, s * .992], .378, .378, [6, 6, 7], MAT.matte, 20);
    for (const x of [-1.38, 1.38]) { const c = body.v.length; body.vert([x, .335, s * .992], [0, 0, s], [6, 6, 7], 0); for (let k = 0; k <= 20; k++) { const t = 2 * Math.PI * k / 20; body.vert([x + .378 * Math.cos(t), .335 + .378 * Math.sin(t), s * .992], [0, 0, s], [6, 6, 7], 0); if (k) body.i.push(c, c + k, c + k + 1); } }
  }
  body.box([2.1, .15, 0], [.17, .012, .78], dark, MAT.metal);
  body.box([2.2, .3, 0], [.055, .07, .5], [8, 8, 9], MAT.matte);
  body.box([-2.24, .27, 0], [.09, .09, .72], dark, MAT.matte);
  const wheel = new Mesh(), tyre = [20, 20, 21];
  wheel.tube([0, 0, -.14], [0, 0, .1], .33, .33, tyre, MAT.tyre, 24);
  wheel.tube([0, 0, .1], [0, 0, .135], .33, .29, tyre, MAT.tyre, 24);
  wheel.tube([0, 0, .135], [0, 0, .11], .29, .24, tyre, MAT.tyre, 24);
  wheel.tube([0, 0, .12], [0, 0, .125], .25, .225, [150, 152, 156], MAT.metal, 24);
  wheel.tube([0, 0, .06], [0, 0, .061], .24, .0, [28, 28, 30], MAT.metal, 24);
  for (let k = 0; k < 10; k++) {
    const t = 2 * Math.PI * k / 10, c = Math.cos(t), s = Math.sin(t), q = [-s * .016, c * .016];
    wheel.quad([c * .03 - q[0], s * .03 - q[1], .125], [c * .235 - q[0], s * .235 - q[1], .115], [c * .235 + q[0], s * .235 + q[1], .115], [c * .03 + q[0], s * .03 + q[1], .125], [165, 167, 172], MAT.metal);
  }
  return { body: body.pack(), wheel: wheel.pack() };
}

export function personMesh() {
  const m = new Mesh(), vest = [255, 106, 0], skin = [176, 122, 88], navy = [28, 34, 56];
  m.ball([0, 1.62, 0], [.12, .15, .12], skin, 0, 10);
  m.ball([0, 1.69, 0], [.14, .1, .14], [240, 240, 235], 0, 10);
  m.ball([0, 1.2, 0], [.17, .34, .25], vest, 0, 12);
  m.box([0, 1.2, 0], [.175, .03, .255], [235, 235, 190], 0);
  for (const s of [-1, 1]) m.tube([0, 1.42, s * .24], [.06 * s, .92, s * .3], .06, .045, vest, 0);
  const leg = new Mesh();
  leg.tube([0, 0, 0], [0, -.86, 0], .1, .07, navy, 0);
  leg.box([.05, -.88, 0], [.13, .05, .055], [20, 20, 20], 0);
  return { torso: m.pack(), leg: leg.pack() };
}

export function worldMesh(T) {
  const g = new Mesh();
  let seed = 11;
  const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const n = T.n, at = (i, d, y = 0) => { const k = (i % n + n) % n; return [T.x[k] - Math.sin(T.th[k]) * d, y, T.z[k] + Math.cos(T.th[k]) * d]; };
  const strip = (d0, d1, y0, y1, col, m, i0 = 0, i1 = n, step = 1) => {
    const nrm = V.norm([0, d1 - d0, 0]);
    for (let i = i0; i < i1; i += step) {
      const c = typeof col === 'function' ? col(i) : col; if (!c) continue;
      const nn = [0, 1, 0], b = g.v.length;
      for (const [k, d, y, e] of [[i, d0, y0, 0], [i, d1, y1, 1], [i + step, d1, y1, 1], [i + step, d0, y0, 0]]) g.vert(at(k, d, y), nn, m === MAT.asphalt ? [e * 255, 128 + T.k[(k % n + n) % n] * 4000, 0] : c, m);
      g.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    return nrm;
  };
  const G = 900;
  g.quad([-G, -.14, G], [G, -.14, G], [G, -.14, -G], [-G, -.14, -G], [92, 112, 60], MAT.grass);
  strip(-HALF, HALF, 0, 0, [0, 0, 0], MAT.asphalt);
  strip(-HALF - 6.6, -HALF, -.05, -.01, [96, 116, 62], MAT.grass);
  strip(HALF, HALF + 6.6, -.01, -.05, [96, 116, 62], MAT.grass);
  const kerb = side => i => { const k = T.k[i % n]; return Math.abs(k) > .0055 || Math.abs(T.k[(i + 14) % n]) > .009 ? ((i >> 1) % 2 ? [206, 30, 32] : [236, 236, 232]) : null; };
  strip(-HALF - .95, -HALF + .1, .0, .05, kerb(-1), 0);
  strip(HALF - .1, HALF + .95, .05, .0, kerb(1), 0);
  // Start line and grid boxes
  const iL = Math.round(T.sLine / T.ds);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 14; c++) {
    const L = T.sLine + r * .8, p = (s, d) => { const q = T.pose(s, d); return [q.x, .015, q.z]; };
    g.quad(p(L, c - 7), p(L, c - 6), p(L + .8, c - 6), p(L + .8, c - 7), (r + c) % 2 ? [235, 235, 235] : [18, 18, 18], 0);
  }
  for (let i = 0; i < 10; i++) { const s = T.sLine - 3.4 - i * 8, d = i % 2 ? 2.6 : -2.6, p = (a, b) => { const q = T.pose(a, b); return [q.x, .015, q.z]; };
    g.quad(p(s, d - 1.2), p(s, d + 1.2), p(s + .16, d + 1.2), p(s + .16, d - 1.2), [230, 230, 230], 0);
    for (const e of [-1.2, 1.1]) g.quad(p(s - 1.4, d + e), p(s - 1.4, d + e + .12), p(s, d + e + .12), p(s, d + e), [230, 230, 230], 0); }
  const clear = (p, m) => T.nearest(p[0], p[2]).d > m;
  // Guard rails, and tyre stacks on the outside of corners
  for (const side of [-1, 1]) for (let i = 0; i < n; i += 3) {
    const d = side * (HALF + 6.7), a = at(i, d), b = at(i + 3, d);
    if (!clear(a, HALF + 6) || !clear(b, HALF + 6)) continue;
    for (const y of [.32, .62, .92]) g.quad([a[0], y - .11, a[2]], [b[0], y - .11, b[2]], [b[0], y + .11, b[2]], [a[0], y + .11, a[2]], [186, 190, 193], MAT.metal);
    g.box([a[0], .5, a[2]], [.05, .55, .05], [110, 112, 114], MAT.metal);
    if (T.k[i % n] * side < -.011) for (let k = 0; k < 3; k++) { const q = at(i + k, d - side * .55); g.tube([q[0], 0, q[2]], [q[0], 1.05, q[2]], .42, .42, i % 6 ? [214, 32, 34] : [238, 238, 234], 0, 8); }
  }
  // Grandstand opposite the trackside camera
  for (const [x0, x1, z0] of [[-72, -3, -16], [3, 72, -16]]) {
    for (let r = 0; r < 14; r++) {
      const y = 1.6 + r * .62, z = z0 - r * .95;
      g.quad([x0, y - .62, z], [x1, y - .62, z], [x1, y, z], [x0, y, z], [150, 152, 156], 0);
      g.quad([x0, y, z], [x1, y, z], [x1, y, z - .95], [x0, y, z - .95], [118, 120, 126], 0);
      g.quad([x0, y, z - .5], [x1, y, z - .5], [x1, y + .92, z - .62], [x0, y + .92, z - .62], [255, 255, 255], MAT.crowd);
    }
    g.quad([x0, 0, z0 - 13.4], [x1, 0, z0 - 13.4], [x1, 15, z0 - 13.4], [x0, 15, z0 - 13.4], [206, 208, 210], 0);
    g.box([(x0 + x1) / 2, 14.6, z0 - 6], [(x1 - x0) / 2, .16, 8.6], [240, 240, 238], 0);
    g.box([(x0 + x1) / 2, 14.4, z0 + 2.5], [(x1 - x0) / 2, .42, .1], [200, 16, 38], 0);
    for (let x = x0 + 1; x <= x1; x += 11.3) { g.tube([x, 0, z0 - 13], [x, 14.6, z0 - 13], .2, .2, [225, 225, 225], MAT.metal); g.tube([x, 8.5, z0 - 12], [x, 14.4, z0 + .5], .11, .11, [225, 225, 225], MAT.metal); }
    for (const x of [x0, x1]) { const b = g.v.length; [[x, 0, z0], [x, 1.6, z0], [x, 10, z0 - 13.4], [x, 0, z0 - 13.4]].forEach(p => g.vert(p, [1, 0, 0], [176, 178, 182], 0)); g.i.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  }
  // Advertising boards along the straight: [column, row] of the sign atlas
  const sign = (a, b, h, k, y = 0) => g.quad([a[0], y, a[2]], [b[0], y, b[2]], [b[0], y + h, b[2]], [a[0], y + h, a[2]], null, MAT.sign, [0, k / 8 + .002, 1, (k + 1) / 8 - .002]);
  for (let i = 0; i < 24; i++) sign([-120 + i * 10, 0, -14.1], [-110.3 + i * 10, 0, -14.1], 1.2, i % 5, .05);
  for (const [s, k] of [[330, 1], [470, 0], [640, 2], [760, 3], [900, 4]]) for (let j = 0; j < 4; j++) {
    const a = T.pose(s + j * 9, -HALF - 7.4), b = T.pose(s + j * 9 + 8.6, -HALF - 7.4); if (clear([a.x, 0, a.z], 13)) sign([a.x, 0, a.z], [b.x, 0, b.z], 1.5, (k + j) % 5, .1);
  }
  // Start gantry
  { const a = T.pose(T.sLine, -9.4), b = T.pose(T.sLine, 9.4), mid = T.pose(T.sLine, 0);
    for (const p of [a, b]) g.box([p.x, 3.6, p.z], [.35, 3.6, .35], [232, 232, 230], MAT.metal);
    g.box([mid.x, 7.2, mid.z], [.45, .85, 9.8], [26, 27, 30], MAT.metal, mid.a);
    const s = d => { const q = T.pose(T.sLine - .5, d); return [q.x, 0, q.z]; }, e = d => { const q = T.pose(T.sLine + .5, d); return [q.x, 0, q.z]; };
    sign(s(-7), s(7), 1.3, 5, 6.55); sign(e(7), e(-7), 1.3, 0, 6.55); }
  // Pit building on the infield side of the back section
  { const cx = 40, z = 48;
    for (let k = -3; k < 4; k++) { const x = cx + k * 17 - 60; g.box([x, 3.4, z + 22], [8.4, 3.4, 7], [228, 229, 230], 0); g.box([x, 5.1, z + 14.9], [8, 1.1, .1], [20, 28, 36], MAT.glass); g.box([x, 1.6, z + 14.9], [6.4, 1.6, .1], [52, 54, 58], 0); g.box([x, 7, z + 21.5], [8.5, .2, 8], [200, 16, 38], 0); } }
  // Floodlights
  const lamps = [];
  for (let i = 0; i < n; i += 48) for (const side of [1]) {
    let p = at(i, (T.k[i] > 0 ? -1 : 1) * (HALF + 10));
    if (Math.abs(p[0]) < 32 && p[2] > 0) p = [p[0] < 0 ? -36 : 36, 0, 17];
    if (!clear(p, HALF + 7)) continue;
    const q = T.nearest(p[0], p[2]).i, dir = V.norm([T.x[q] - p[0], 0, T.z[q] - p[2]]), ang = Math.atan2(dir[2], dir[0]);
    g.tube([p[0], 0, p[2]], [p[0], 17, p[2]], .26, .14, [168, 172, 176], MAT.metal);
    for (let k = -1; k <= 1; k++) for (const y of [16.6, 17.5]) { const c = [p[0] + dir[0] * .4 - dir[2] * k * 1.1, y, p[2] + dir[2] * .4 + dir[0] * k * 1.1]; g.box(c, [.12, .36, .48], [255, 250, 235], MAT.flood, ang); }
    lamps.push([p[0] + dir[0] * 5, 16.5, p[2] + dir[2] * 5]);
  }
  // Trees
  for (let k = 0, made = 0; k < 4000 && made < 340; k++) {
    const x = -330 + rnd() * 660, z = -290 + rnd() * 400;
    if (T.nearest(x, z).d < 21 + rnd() * 16) continue;
    if (Math.abs(x) < 88 && z > -36 && z < 80) continue;
    if (x > -100 && x < 100 && z > 40 && z < 90) continue;
    made++;
    const s = .8 + rnd() * .7, y = -.1, tone = rnd() * 26, c = [52 + tone, 88 + tone * .9, 38 + tone * .3];
    if (rnd() < .4) {
      g.tube([x, y, z], [x, 2 * s, z], .2, .16, [84, 64, 46], 0, 5);
      for (let j = 0; j < 4; j++) g.tube([x, (1.4 + j * 1.9) * s, z], [x, (4.3 + j * 1.95) * s, z], (2.3 - j * .45) * s, .05, [c[0] * .62, c[1] * .74, c[2] * .9], MAT.leaf, 9);
    } else {
      g.tube([x, y, z], [x, 3.4 * s, z], .26, .17, [96, 76, 56], 0, 5);
      for (let j = 0; j < 5; j++) { const a = j * 2.4 + rnd(), r = j ? 1.35 * s : 0; g.ball([x + Math.cos(a) * r, (4.6 + rnd() * 1.6) * s, z + Math.sin(a) * r], [1.9 * s, 1.6 * s, 1.9 * s], c, MAT.leaf, 8, .3, rnd); }
    }
  }
  // Distant hills
  for (const [r, h, c] of [[560, 62, [104, 126, 96]], [780, 120, [112, 128, 128]]]) {
    const a = [], b = [];
    for (let k = 0; k <= 90; k++) { const t = 2 * Math.PI * k / 90, y = h * (.35 + .3 * Math.sin(t * 5 + r) * Math.sin(t * 2.3) + .25 * Math.sin(t * 13 + 2) * .6 + rnd() * .1); a.push([r * Math.cos(t), -6, r * Math.sin(t)]); b.push([(r + 90) * Math.cos(t), Math.max(8, y), (r + 90) * Math.sin(t)]); }
    g.loft([a, b], c, MAT.hill, false);
  }
  return { ...g.pack(), lamps };
}

export function signAtlas() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
  const x = c.getContext('2d');
  [['EDGECAM', '#c8102e', '#fff'], ['NILE CIRCUIT', '#f4f4f0', '#0b5fb0'], ['EMBEDDED LINUX', '#17181a', '#fff'], ['VISION / C++', '#ffc400', '#17181a'], ['EDGECAM LAB', '#0b5fb0', '#fff'], ['START', '#17181a', '#fff'], ['', '#17181a', '#fff'], ['', '#17181a', '#fff']]
    .forEach(([t, bg, fg], i) => { x.fillStyle = bg; x.fillRect(0, i * 128, 1024, 128); x.fillStyle = fg; x.font = 'italic 900 92px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, 512, i * 128 + 68, 960); });
  return c;
}
export { hex };
