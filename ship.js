// 恒星级战舰：全部几何由代码生成，没有外部模型文件。
// 建模坐标：x 右舷，y 背面（上层建筑一侧），z 舰首；1 个单位 = 100 米，全长约 12.6。建完整体转成舰首朝 +y、背面朝 -z（和阵列里的站位一致）。
// 三档细节：2 = 特写用（一块块装甲板、沟槽里的机件都是真的几何体），1 = 中景，0 = 远景（只有大形体）。三档的大形体完全一样，换档时轮廓不变。
// 比装甲板更细的东西（板内的小板、板缝、百叶、舷号、识别带、舷窗）不在这里，在 film.js 的着色器里按距离一层层画出来。
import * as THREE from "three";

export const PART = { PLATE: 0, HULL: 1, MECH: 2, TANK: 3, RAD: 4, BELL: 5, GLOW: 6, GLASS: 7, LAMP: 9, PLATEW: 10 };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), T1 = V(), NOSURF = [0, 0, -2, -2];
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };

class Builder {
  constructor(level) { this.L = level; this.pos = []; this.nor = []; this.part = []; this.tone = []; this.surf = []; this.dim = []; this.cd = [0, 0]; }

  // 每个顶点：位置、法线、部件编号、深浅（0–1 的随机数）、蒙皮坐标（沿舰长、沿截面、板内 0–1 的两个坐标；没有就是 -2）、所在这块板的宽和长（cd）
  tri(a, b, c, n, part, tone, sa = NOSURF, sb = NOSURF, sc = NOSURF) {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.nor.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
    this.part.push(part, part, part); this.tone.push(tone, tone, tone);
    this.surf.push(sa[0], sa[1], sa[2], sa[3], sb[0], sb[1], sb[2], sb[3], sc[0], sc[1], sc[2], sc[3]);
    const d = this.cd; this.dim.push(d[0], d[1], d[0], d[1], d[0], d[1]);
  }
  quad(a, b, c, d, n, part, tone, sa, sb, sc, sd) { this.tri(a, b, c, n, part, tone, sa, sb, sc); this.tri(a, c, d, n, part, tone, sa, sc, sd); }

  // 有朝向的盒子：中心 c，三根互相垂直的轴 U、W、N，半长 a、b、h；r > 0 时棱和角都削掉一刀（只在特写档做），棱上才有高光
  obox(c, U, W, N, a, b, h, part, tone, r = 0) {
    if (this.L < 2) r = 0;
    r = Math.min(r, a * 0.45, b * 0.45, h * 0.45);
    const ax = [U, W, N], he = [a, b, h];
    const P = (s, k) => { const o = c.clone(); for (let i = 0; i < 3; i++) o.addScaledVector(ax[i], s[i] * (i === k ? he[i] : he[i] - r)); return o; };
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
      const i = (k + 1) % 3, j = (k + 2) % 3, g = (si, sj) => { const q = [0, 0, 0]; q[k] = s; q[i] = si; q[j] = sj; return P(q, k); };
      this.quad(g(-1, -1), g(1, -1), g(1, 1), g(-1, 1), ax[k].clone().multiplyScalar(s), part, tone);
    }
    if (r <= 0) return;
    for (let k = 0; k < 3; k++) { const i = (k + 1) % 3, j = (k + 2) % 3;
      for (const si of [-1, 1]) for (const sj of [-1, 1]) {
        const g = (sk, face) => { const q = [0, 0, 0]; q[k] = sk; q[i] = si; q[j] = sj; return P(q, face); };
        this.quad(g(-1, i), g(1, i), g(1, j), g(-1, j), ax[i].clone().multiplyScalar(si).addScaledVector(ax[j], sj).normalize(), part, tone);
      } }
    for (const su of [-1, 1]) for (const sw of [-1, 1]) for (const sn of [-1, 1]) { const q = [su, sw, sn];
      this.tri(P(q, 0), P(q, 1), P(q, 2), U.clone().multiplyScalar(su).addScaledVector(W, sw).addScaledVector(N, sn).normalize(), part, tone); }
  }
  box(x, y, z, w, h, d, part, tone, r = 0) { this.obox(V(x, y, z), X, Y, Z, w / 2, h / 2, d / 2, part, tone, r); }

  // 大盒子：特写档在每个面上再铺一层装甲板，不然就是一块光板。o.win：四壁有舷窗（顶和底没有）
  pbox(c, w, h, d, tone, r, R, o) {
    this.obox(c, X, Y, Z, w / 2, h / 2, d / 2, o.win ? PART.PLATEW : PART.PLATE, tone, r);
    if (this.L < 2) return;
    const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r, q = { ...o, kind: "plates", noBase: true };
    for (const s of [-1, 1]) {
      const x = c.x + (s * w) / 2, y = c.y + (s * h) / 2, z = c.z + (s * d) / 2;
      this.patch(V(x, c.y - hy, c.z - hz), V(x, c.y + hy, c.z - hz), V(x, c.y + hy, c.z + hz), V(x, c.y - hy, c.z + hz), 0, { ...q, out: V(s, 0, 0) }, R);
      this.patch(V(c.x - hx, y, c.z - hz), V(c.x + hx, y, c.z - hz), V(c.x + hx, y, c.z + hz), V(c.x - hx, y, c.z + hz), 0, { ...q, win: false, out: V(0, s, 0) }, R);
      this.patch(V(c.x - hx, c.y - hy, z), V(c.x + hx, c.y - hy, z), V(c.x + hx, c.y + hy, z), V(c.x - hx, c.y + hy, z), 0, { ...q, out: V(0, 0, s) }, R);
    }
  }

  // 现成的几何体（圆柱、回转体……）：摆到位后并进来
  geo(g, m, part, tone) {
    const gg = g.index ? g.toNonIndexed() : g; gg.applyMatrix4(m);
    const p = gg.attributes.position.array, n = gg.attributes.normal.array;
    for (let i = 0; i < p.length; i++) { this.pos.push(p[i]); this.nor.push(n[i]); }
    for (let i = 0; i < p.length / 3; i++) { this.part.push(part); this.tone.push(tone); this.surf.push(0, 0, -2, -2); this.dim.push(0, 0); }
  }
  // 圆柱或圆台：中心 c，轴线 dir，-dir 一头半径 r0、+dir 一头半径 r1
  cyl(c, dir, r0, r1, len, seg, part, tone, open = false) {
    this.geo(new THREE.CylinderGeometry(r1, r0, len, seg, 1, open), new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromUnitVectors(Y, dir), V(1, 1, 1)), part, tone);
  }
  // 从 p 到 q 的一根方杆
  beam(p, q, w, part, tone) {
    const d = V().subVectors(q, p), len = d.length(); d.normalize();
    const u = V().crossVectors(d, Math.abs(d.y) < 0.9 ? Y : X).normalize(), v = V().crossVectors(d, u);
    this.obox(V().addVectors(p, q).multiplyScalar(0.5), u, v, d, w / 2, w / 2, len / 2, part, tone);
  }

  // 一块四边形表面上的局部坐标：A→B 沿截面，A→D 沿舰长；out 是朝外的大致方向（不给就按离舰体轴线的方向）
  frame(A, B, C, D, out) {
    const P = (s, t) => V().copy(A).lerp(B, s).lerp(T1.copy(D).lerp(C, s), t);
    const eS = V().subVectors(B, A).normalize(), eT = V().subVectors(D, A).normalize(), N = V().crossVectors(eS, eT).normalize(), mid = P(0.5, 0.5);
    if (out ? N.dot(out) < 0 : N.x * mid.x + N.y * mid.y < 0) N.negate();
    eT.crossVectors(N, eS).normalize(); if (eT.dot(T1.subVectors(D, A)) < 0) eT.negate();
    return { P, eS, eT, N, lenS: (A.distanceTo(B) + D.distanceTo(C)) / 2, lenT: (A.distanceTo(D) + B.distanceTo(C)) / 2 };
  }

  // 在一块表面上撒机件：盒子、管线、卧着的罐子。都顺着舰体的方向摆，看着才像造出来的，不像撒上去的
  scatter(A, B, C, D, dens, hmax, R, out) {
    if (this.L === 0) return;
    const f = this.frame(A, B, C, D, out), n = Math.round(f.lenS * f.lenT * dens * (this.L === 2 ? 1 : 0.12)), big = this.L === 2 ? 1 : 2.2, part = PART.MECH;
    for (let i = 0; i < n; i++) {
      const s = R(), t = R(), k = R(), tone = R(), c = f.P(s, t), ms = Math.min(s, 1 - s) * f.lenS, mt = Math.min(t, 1 - t) * f.lenT;
      if (k < 0.58) {
        const a = Math.min((0.006 + 0.03 * R() * R()) * big, ms), b = Math.min((0.01 + 0.08 * R() * R()) * big, mt), h = hmax * (0.12 + 0.88 * R() * R());
        if (a > 0.003 && b > 0.003) this.obox(c.addScaledVector(f.N, h), f.eS, f.eT, f.N, a, b, h, part, tone, a > 0.018 && h > 0.01 ? 0.004 : 0);
      } else if (k < 0.84) {
        const b = Math.min(0.06 + 0.55 * R() * R(), mt), a = (0.004 + 0.007 * R()) * big;
        if (b > 0.03 && ms > a) this.obox(c.addScaledVector(f.N, a), f.eS, f.eT, f.N, a, b, a, part, tone);
      } else {
        const rad = Math.min((0.008 + 0.02 * R()) * big, ms), len = Math.min(0.05 + 0.16 * R(), 2 * mt);
        if (rad > 0.004 && len > 0.02) this.cyl(c.addScaledVector(f.N, rad * 0.8), f.eT, rad, rad, len, this.L === 2 ? 10 : 6, part, tone);
      }
    }
  }

  // 舰体表面的一块：o.kind = "plates" 铺装甲板；"trench" 是露着机件的沟
  patch(A, B, C, D, v0, o, R) {
    const f = this.frame(A, B, C, D, o.out), L = this.L, plates = o.kind === "plates";
    const du = Math.abs(D.z - A.z) > 1e-4 ? D.z - A.z : f.lenT;                                         // 不顺着舰长走的面（盒子的前后两面）：拿面上的长度当"沿舰长"的坐标
    const S = (s, t, ps = -1, pt = -1) => [A.z + du * t, v0 + s * f.lenS, ps, pt];
    const base = plates ? (L === 2 ? PART.HULL : o.win ? PART.PLATEW : PART.PLATE) : PART.MECH, n0 = L === 0 ? 1 : Math.max(1, Math.ceil(f.lenT / 0.45)), m0 = L === 0 ? 1 : Math.max(1, Math.ceil(f.lenS / 0.35));
    if (!o.noBase) for (let r = 0; r < n0; r++) for (let q = 0; q < m0; q++) { const s0 = q / m0, s1 = (q + 1) / m0, t0 = r / n0, t1 = (r + 1) / n0;
      this.quad(f.P(s0, t0), f.P(s1, t0), f.P(s1, t1), f.P(s0, t1), f.N, base, plates ? 0.5 : 0.12, S(s0, t0), S(s1, t0), S(s1, t1), S(s0, t1)); }
    if (!plates) { this.scatter(A, B, C, D, o.dens, o.hmax, R, o.out); return; }
    if (L < 2) return;
    // 一圈一圈地铺：每圈宽窄不一，圈里的板长短不一，上下两圈错开缝
    const gs = o.gap / f.lenS / 2, gt = o.gap / f.lenT / 2, tc = [0];
    for (;;) { const t = tc[tc.length - 1] + (o.ct * (0.55 + 1.5 * R() * R())) / f.lenT; if (t > 1 - (0.5 * o.ct) / f.lenT) break; tc.push(t); }
    tc.push(1);
    for (let r = 0; r < tc.length - 1; r++) {
      const t0 = tc[r], t1 = tc[r + 1], ns = Math.max(1, Math.round((f.lenS / o.cs) * (0.6 + 0.8 * R()))), off = (r % 2) * 0.5, cuts = [0];
      for (let k = 1; k < ns + (off ? 1 : 0); k++) { const s = (k - off + (R() - 0.5) * 0.35) / ns; if (s > 0.05 && s < 0.95) cuts.push(s); }
      cuts.push(1);
      if (o.rib && r > 0 && R() < o.rib) { const p = f.P(0, t0), q = f.P(1, t0), u = V().subVectors(q, p), len = u.length(); u.normalize();           // 有的圈缝上压一道肋
        this.obox(p.add(q).multiplyScalar(0.5).addScaledVector(f.N, 0.008), u, V().crossVectors(f.N, u), f.N, len / 2, 0.008, 0.012, PART.PLATE, 0.3, 0.003); }
      for (let k = 0; k < cuts.length - 1; k++) {
        const s0 = cuts[k] + gs, s1 = cuts[k + 1] - gs, a0 = t0 + gt, a1 = t1 - gt, u = R(), tone = R(), h = o.h0 + (o.h1 - o.h0) * R() ** 3;   // 大多数板一样厚，少数几块垫高
        if (s1 - s0 < 0.01 || a1 - a0 < 0.01) continue;
        if (u < o.skip) { this.scatter(f.P(s0, a0), f.P(s1, a0), f.P(s1, a1), f.P(s0, a1), 2600, o.h0 * 1.6, R, f.N); continue; }   // 缺一块板：露出底下的机件
        const part = o.win ? PART.PLATEW : PART.PLATE, ws = (s1 - s0) * f.lenS, wt = (a1 - a0) * f.lenT;
        const up = f.N.clone().multiplyScalar(h), lo = [f.P(s0, a0), f.P(s1, a0), f.P(s1, a1), f.P(s0, a1)], hi = lo.map((p) => p.clone().add(up));
        this.cd = [ws, wt]; this.quad(hi[0], hi[1], hi[2], hi[3], f.N, part, tone, S(s0, a0, 0, 0), S(s1, a0, 1, 0), S(s1, a1, 1, 1), S(s0, a1, 0, 1)); this.cd = [0, 0];
        const sn = [f.eT.clone().negate(), f.eS, f.eT, f.eS.clone().negate()];
        for (let e = 0; e < 4; e++) this.quad(lo[e], lo[(e + 1) % 4], hi[(e + 1) % 4], hi[e], sn[e], PART.PLATE, tone);
        if (ws > 0.05 && wt > 0.06 && R() < 0.16) {                                                    // 板上再压一小块：检修口盖、加强片
          const hh = 0.002 + 0.004 * R(), c = f.P(s0 + (s1 - s0) * (0.3 + 0.4 * R()), a0 + (a1 - a0) * (0.3 + 0.4 * R())).addScaledVector(f.N, h + hh);
          this.obox(c, f.eS, f.eT, f.N, ws * (0.12 + 0.16 * R()), wt * (0.12 + 0.2 * R()), hh, R() < 0.3 ? PART.MECH : PART.PLATE, R(), 0.0015);
        }
      }
    }
  }

  // 把一串八边形截面连成舰体
  loft(st, faceOpt, R) {
    for (let i = 0; i < st.length - 1; i++) { const a = st[i], c = st[i + 1]; let v0 = 0;
      for (let j = 0; j < 8; j++) { const k = (j + 1) % 8, A = V(a.s[j][0], a.s[j][1], a.z), B = V(a.s[k][0], a.s[k][1], a.z), C = V(c.s[k][0], c.s[k][1], c.z), D = V(c.s[j][0], c.s[j][1], c.z);
        this.patch(A, B, C, D, v0, faceOpt(j, i), R); v0 += A.distanceTo(B); } }
    for (const [e, dir] of [[st[0], -1], [st[st.length - 1], 1]]) for (let j = 0; j < 8; j++) { const k = (j + 1) % 8;
      this.tri(V(e.cx ?? 0, 0, e.z), V(e.s[j][0], e.s[j][1], e.z), V(e.s[k][0], e.s[k][1], e.z), V(0, 0, dir), PART.MECH, 0.3); }
  }
  // 在舰体的某一个面上垫高一层：一条条厚装甲带压在蒙皮外面，舰体才有层次
  belt(secAt, j, z0, z1, s0, s1, H, o, R) {
    const pa = secAt(z0), pb = secAt(z1), k = (j + 1) % 8, f = this.frame(V(pa[j][0], pa[j][1], z0), V(pa[k][0], pa[k][1], z0), V(pb[k][0], pb[k][1], z1), V(pb[j][0], pb[j][1], z1));
    const lift = f.N.clone().multiplyScalar(H), lo = [f.P(s0, 0), f.P(s1, 0), f.P(s1, 1), f.P(s0, 1)], hi = lo.map((p) => p.clone().add(lift)), sn = [f.eT.clone().negate(), f.eS, f.eT, f.eS.clone().negate()];
    for (let e = 0; e < 4; e++) this.quad(lo[e], lo[(e + 1) % 4], hi[(e + 1) % 4], hi[e], sn[e], PART.PLATE, 0.42);
    this.patch(hi[0], hi[1], hi[2], hi[3], 0, { ...o, out: f.N }, R);
  }

  // 近防炮塔：底座、炮身、两根炮管
  turret(p, up, fwd, R) {
    const side = V().crossVectors(up, fwd).normalize(), k = 0.8 + 0.5 * R();
    this.obox(p.clone().addScaledVector(up, 0.012 * k), side, fwd, up, 0.05 * k, 0.05 * k, 0.012 * k, PART.MECH, 0.5, 0.004);
    if (this.L === 0) return;
    this.cyl(p.clone().addScaledVector(up, 0.04 * k), up, 0.036 * k, 0.028 * k, 0.034 * k, 8, PART.PLATE, 0.6);
    const aim = fwd.clone().addScaledVector(up, 0.35).normalize();
    for (const s of [-1, 1]) this.cyl(p.clone().addScaledVector(up, 0.05 * k).addScaledVector(side, s * 0.012 * k).addScaledVector(aim, 0.085 * k), aim, 0.0045 * k, 0.0045 * k, 0.15 * k, 6, PART.MECH, 0.2);
  }
}

// 舰级只决定造型，不占用飞行、命中顺序的随机数。坐标仍是舰首 +Z。
export const HULL = { LINE: 0, RING: 1, FORK: 2, PORT: 3, CROWN: 4 };

function superstructure(b, type, lamps, small) {
  const R = rng(704 + type), detail = b.L > 0;
  const deck = (x, y, z, w, h, d, win = false) =>
    b.pbox(V(x, y, z), w, h, d, 0.64, 0.022, R, { ...small, win });
  const light = (x, y, z, c) => lamps.push({ p: V(x, y, z), c, r: 0.032, px: 0, run: 0 });
  const ice = [0.38, 0.76, 1], amber = [1, 0.38, 0.075];

  if (type === HULL.RING) {
    // 两列错开的扇形舱，每段都有独立外壳、带窗的夹层与内环。空隙透出星光。
    const segments = 28;
    for (const [z, radius, width] of [[-0.86, 1.94, 0.36], [-0.35, 1.76, 0.19]]) {
      for (let i = 0; i < segments; i++) {
        const angle = (i + (z > -0.5 ? 0.5 : 0)) * 2 * Math.PI / segments;
        const radial = V(Math.cos(angle), Math.sin(angle), 0);
        const tangent = V(-radial.y, radial.x, 0);
        const point = (r, offset = 0) => V(0, 0, z + offset).addScaledVector(radial, r);
        const arc = (r, h, dz, depth, part, tone) =>
          b.obox(point(r, dz), tangent, Z, radial, r * 0.111, depth, h, part, tone, 0.014);
        arc(radius, 0.105, 0, width / 2, i % 7 === 0 ? PART.MECH : PART.PLATEW, R());
        if (i % 4 === 0) b.beam(point(0.5), point(radius), 0.107, PART.MECH, 0.55);
        if (!detail) continue;
        arc(radius - 0.135, 0.04, 0, width * 0.31, PART.MECH, 0.4);
        arc(radius + 0.107, 0.009, 0, 0.012, PART.GLASS, z > -0.5 ? 0.55 : 0.1);
        for (const sign of [-1, 1]) {
          arc(radius + 0.122, 0.021, sign * width * 0.4, 0.028, PART.PLATE, 0.73);
          if (i % 4 === 0) b.beam(point(0.65, sign * 0.38), point(radius - 0.16), 0.038, PART.PLATE, 0.67);
        }
        if (i % 7 === 0) light(...point(radius + 0.16).toArray(), amber);
      }
    }
  }

  if (type === HULL.FORK) {
    // 双舷向前伸出，露出中央的长槽。斜向承力架之间能透视到另一侧。
    for (const s of [-1, 1]) {
      const nodes = [[-0.7, 0.84, 0.27, 0.36], [0.8, 1.33, 0.39, 0.48],
        [3.6, 1.41, 0.29, 0.34], [5.95, 1.22, 0.17, 0.15], [6.68, 1.15, 0.095, 0.085]];
      const sections = nodes.map(([z, x, w, h]) => ({
        z, cx: s * x, s: [[0.55,1],[1,0.5],[1,-0.5],[0.55,-1],[-0.55,-1],[-1,-0.5],[-1,0.5],[-0.55,1]]
          .map(([u, v]) => [s * x + u * w, v * h]),
      }));
      b.loft(sections, (j) => ({ ...small, out: V([1,1,1,0,-1,-1,-1,0][j], [1,0,-1,-1,-1,0,1,1][j], 0),
        kind: 'plates', cs: 0.14, ct: 0.31, win: j === 1 || j === 5 }), R);
      for (const z of [0.4, 1.8, 3.0]) {
        b.beam(V(s * 0.36, 0, z - 0.53), V(s * 1.38, 0, z), 0.245, PART.PLATE, 0.56);
        if (detail) b.beam(V(s * 0.4, 0, z + 0.38), V(s * 1.28, 0, z), 0.073, PART.MECH, 0.32);
      }
      if (detail) {
        b.beam(V(s * 1.72, 0, 0.86), V(s * 1.70, 0, 3.6), 0.02, PART.GLASS, 0.55);
        b.beam(V(s * 1.33, 0.48, 0.8), V(s * 1.41, 0.34, 3.6), 0.055, PART.MECH, 0.45);
      }
      light(s * 1.15, 0.05, 6.7, ice);
    }
  }

  if (type === HULL.PORT) {
    // 一侧是纵贯三百米的开放式船坞，另一侧是层叠的散热翼。
    deck(1.12, 0, 1.24, 0.68, 0.84, 3.3, true);
    for (const s of [-1, 1]) {
      deck(1.55, s * 0.44, 1.45, 1.52, 0.21, 4.25);
      b.box(1.77, s * 0.327, 1.4, 0.8, 0.025, 3.95, PART.MECH, 0.18);
      b.box(2.168, s * 0.309, 1.4, 0.022, 0.024, 3.93, PART.GLASS, 0.14);
      for (const z of [-0.47, 0.45, 1.4, 2.35, 3.28]) {
        if (detail) b.box(1.69, s * 0.559, z, 1.12, 0.065, 0.12, PART.MECH, 0.53, 0.01);
        b.beam(V(-0.7, 0, z), V(-1.8, s * 0.7, z - 0.34), 0.09, PART.PLATE, 0.5);
        b.obox(V(-1.41, s * 0.43, z - 0.49), V(-0.84, s * 0.543, 0), Z, V(s * 0.543, 0.84, 0),
          0.58, 0.33, 0.026, PART.RAD, 0.35);
      }
    }
    for (const z of [-0.44, 1.38, 3.26]) {
      b.box(2.25, 0, z, 0.11, 0.82, 0.092, PART.PLATE, 0.6, 0.02);
      light(2.32, 0.26, z, amber);
    }
    if (detail) for (let i = 0; i < 13; i++) {
      const z = -0.25 + 0.26 * i;
      b.box(1.47, 0, z, 0.05, 0.53, 0.215, PART.MECH, R());
      b.box(1.51, 0.17, z, 0.04, 0.034, 0.17, PART.GLASS, 0.5);
      b.box(1.51, -0.12, z, 0.04, 0.014, 0.17, PART.GLASS, 0.1);
    }
    deck(1.37, 0.72, -0.03, 0.36, 0.38, 0.92, true);
    deck(1.42, 0.95, 0.1, 0.61, 0.1, 0.58, true);
  }

  if (type === HULL.CROWN) {
    // 退台式舰桥，中央通廊两侧各一座瞭望塔。正面窗带在逆光中勾出高度。
    for (const sign of [-1, 1]) {
      deck(sign * 0.45, 0.70, -0.1, 0.31, 0.45, 1.75, true);
      deck(sign * 0.48, 1.06, -0.19, 0.23, 0.54, 0.66, true);
      deck(sign * 0.48, 1.39, -0.08, 0.42, 0.17, 0.77);
      b.box(sign * 0.48, 1.38, 0.315, 0.38, 0.048, 0.025, PART.GLASS, 0.15);
      b.beam(V(sign * 0.89, 0.15, -0.12), V(sign * 0.5, 1.37, -0.14), 0.086, PART.PLATE, 0.75);
      if (detail) for (let i = 0; i < 4; i++) {
        const x = sign * (0.41 + 0.05 * i), height = 0.12 + 0.37 * R();
        b.cyl(V(x, 1.47 + height / 2, -0.22), Y, 0.014, 0.004, height, 6, PART.MECH, 0.55);
      }
      light(sign * 0.65, 1.49, 0.2, amber);
    }
    deck(0, 1.22, -0.09, 0.95, 0.104, 0.23, true);
    b.box(0, 1.22, 0.035, 0.73, 0.036, 0.014, PART.GLASS, 0.55);
  }
}


export function buildShip(level, type = HULL.LINE) {
  const b = new Builder(level), L = level, hero = L === 2, seg = [8, 14, 28][L], lamps = [], floods = [];
  const sec = (w, wt, wb, ht, hb, yU, yL) => [[wt, ht], [w, yU], [w, yL], [wb, -hb], [-wb, -hb], [-w, yL], [-w, yU], [-wt, ht]];
  const secAt = (st) => (z) => { let i = 0; while (i < st.length - 2 && z > st[i + 1].z) i++; const a = st[i], c = st[i + 1], t = (z - a.z) / (c.z - a.z); return a.s.map((p, k) => [p[0] + (c.s[k][0] - p[0]) * t, p[1] + (c.s[k][1] - p[1]) * t]); };
  const plateOpt = (win) => ({ kind: "plates", cs: 0.13, ct: 0.2, h0: 0.004, h1: 0.016, gap: 0.005, skip: 0.03, rib: 0.22, win });
  const small = { cs: 0.085, ct: 0.13, h0: 0.0025, h1: 0.008, gap: 0.004, skip: 0.025 };               // 上层建筑、炮座这些小一号的东西，板也小一号
  const smallW = { ...small, win: true };

  // ── 前舰体：装甲区和舰首。八边形截面，两舷腰线是一道露着机件的沟 ──
  const fore = [
    { z: -0.9, s: sec(0.80, 0.50, 0.42, 0.56, 0.50, 0.20, -0.16) },
    { z: 0.2, s: sec(0.95, 0.58, 0.50, 0.62, 0.55, 0.22, -0.18) },
    { z: 2.4, s: sec(0.90, 0.52, 0.46, 0.58, 0.52, 0.20, -0.17) },
    { z: 3.6, s: sec(0.66, 0.36, 0.34, 0.44, 0.40, 0.15, -0.13) },
    { z: 4.8, s: sec(0.40, 0.20, 0.20, 0.28, 0.26, 0.09, -0.08) },
    { z: 5.3, s: sec(0.29, 0.14, 0.14, 0.20, 0.19, 0.06, -0.06) }];
  // 舰首截面逐站放样。开叉型收窄中央舰体，环舰与高桥舰的前肩更厚。
  const widths = [
    [1, 1, 1, 1, 1, 1],
    [0.92, 0.92, 1.12, 1.44, 1.66, 1.22],
    [0.98, 0.94, 0.74, 0.68, 0.71, 0.75],
    [1, 1.13, 1.26, 1.3, 1.2, 1.11],
    [1.25, 1.42, 1.28, 1.32, 1.56, 1.84],
  ][type];
  fore.forEach((section, i) => {
    for (const point of section.s) point[0] *= widths[i];
  });
  b.loft(fore, (j, i) => ((j === 1 || j === 5) && i < 3 ? { kind: "trench", dens: 1100, hmax: 0.03 } : plateOpt((j === 0 || j === 6) && i < 3)), rng(101));
  const at = secAt(fore), deckY = (z) => at(z)[0][1], keelY = (z) => at(z)[3][1], halfW = (z) => at(z)[1][0];
  { const R = rng(111);                                                                                // 压在蒙皮外面的厚装甲带：上斜面四条，下斜面四条
    for (const j of [0, 6]) for (const [z0, z1] of [[-0.78, 0.02], [0.3, 1.2], [1.38, 2.28], [2.5, 3.42]]) b.belt(at, j, z0, z1, j === 0 ? 0.05 : 0.42, j === 0 ? 0.58 : 0.95, 0.034, plateOpt(false), R);
    for (const j of [2, 4]) for (const [z0, z1] of [[-0.72, 0.3], [0.48, 1.6], [1.78, 2.3], [2.5, 3.45]]) b.belt(at, j, z0, z1, j === 2 ? 0.3 : 0.06, j === 2 ? 0.94 : 0.7, 0.03, plateOpt(false), R);
  }

  // ── 舰尾的动力段 ──
  const aft = [
    { z: -5.3, s: sec(0.92, 0.60, 0.60, 0.70, 0.70, 0.30, -0.30) },
    { z: -4.9, s: sec(1.08, 0.70, 0.70, 0.80, 0.80, 0.34, -0.34) },
    { z: -4.1, s: sec(1.00, 0.62, 0.60, 0.72, 0.70, 0.30, -0.28) },
    { z: -3.8, s: sec(0.55, 0.36, 0.36, 0.42, 0.42, 0.18, -0.18) }];
  b.loft(aft, (j, i) => ((j === 1 || j === 5) && i === 1 ? { kind: "trench", dens: 1100, hmax: 0.035 } : plateOpt(false)), rng(102));
  if (L > 0) for (const z of [-4.88, -4.5, -4.12]) for (const s of [-1, 1]) {                         // 动力段外面的加强肋
    b.box(0, s * (z < -4.7 ? 0.81 : 0.75), z, 1.5, 0.05, 0.06, PART.MECH, 0.4, 0.008);
    b.box(s * (z < -4.7 ? 1.09 : 1.03), 0, z, 0.05, 0.72, 0.06, PART.MECH, 0.4, 0.008);
  }
  // 动力段两侧的外挂舱：姿态发动机和航行灯。舰尾因此比舰身宽出一截
  for (const s of [-1, 1]) { const R = rng(120 + s);
    b.pbox(V(s * 1.56, 0, -4.5), 0.26, 0.36, 1.2, 0.5, 0.02, R, small);
    b.box(s * 1.24, 0, -4.5, 0.4, 0.14, 0.55, PART.PLATE, 0.4, 0.015);
    if (L > 0) { for (const y of [-0.12, 0.12]) b.beam(V(s * 1.05, y * 2, -4.15), V(s * 1.45, y, -4.3), 0.035, PART.MECH, 0.4);
      for (const dz of [-1, 1]) b.cyl(V(s * 1.56, 0, -4.5 + dz * 0.66), V(0, 0, dz), 0.05, 0.085, 0.12, 10, PART.BELL, 0.5, true);
      b.cyl(V(s * 1.74, 0, -4.5), V(s, 0, 0), 0.05, 0.08, 0.1, 10, PART.BELL, 0.5, true); }
    lamps.push({ p: V(s * 1.72, 0.2, -3.95), c: [0.55, 0.75, 1.0], r: 0.03, px: 0.8, run: 0 });
    lamps.push({ p: V(s * 1.7, -0.19, -5.02), c: s < 0 ? [1.0, 0.1, 0.06] : [0.12, 1.0, 0.3], r: 0.03, px: 0, run: 0 });   // 左红右绿的航行灯：只有离得近才看得见
  }

  // ── 中段：一根脊梁，挂着四个聚变燃料罐，外面是笼架和两舷的装甲。水滴就从这里横穿过去 ──
  b.box(0, 0, -2.35, 0.34, 0.34, 3.0, PART.MECH, 0.3, 0.02);
  if (L === 0) {
    b.box(0, 0, -2.4, 1.85, 0.93, 2.75, PART.MECH, 0.37);
  } else {
    const rotation = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    const tank = (x, y, radius) => b.geo(
      new THREE.CapsuleGeometry(radius, 1.9, hero ? 10 : 5, seg),
      new THREE.Matrix4().makeTranslation(x, y, -2.4).multiply(rotation),
      PART.TANK, radius > 0.3 ? 0.6 : 0.3,
    );
    for (const sign of [-1, 1]) {
      tank(sign * 0.56, 0, 0.36);
      tank(0, sign * 0.4, 0.2);
    }
  }
  if (L > 0) for (const s of [-1, 1]) for (const z of [-3.3, -2.9, -2.5, -1.5]) {                     // 罐子上的箍
    b.cyl(V(s * 0.56, 0, z), Z, 0.372, 0.372, 0.05, seg, PART.MECH, 0.25); b.cyl(V(0, s * 0.4, z), Z, 0.21, 0.21, 0.04, seg, PART.MECH, 0.25); }
  { const R = rng(112);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      b.box(sx * 1.0, sy * 0.52, -2.4, 0.06, 0.06, 3.0, PART.MECH, 0.45, 0.01);                        // 笼架的四根纵梁
      b.pbox(V(sx * 1.01, sy * 0.33, -2.4), 0.07, 0.32, 2.84, 0.5, 0.012, R, small);                    // 两舷的装甲：上下各一条，中间留一道缝，看得见里面的罐子。上面那条刷着舷号
      b.obox(V(sx * 0.6, sy * 0.56, -2.36), X, Z, Y, 0.33, 1.3, 0.008, PART.RAD, 0.5);                  // 散热板：贴在笼架的上下两面
      if (L > 0) b.box(sx * 0.6, sy * 0.57, -2.36, 0.7, 0.02, 0.03, PART.MECH, 0.4);
    }
  }
  for (const z of [-3.74, -3.1, -1.62, -0.98]) for (const s of [-1, 1]) { b.box(0, s * 0.52, z, 2.0, 0.05, 0.05, PART.MECH, 0.4, 0.008); b.box(s * 1.0, 0, z, 0.05, 1.0, 0.05, PART.MECH, 0.4, 0.008); }
  if (hero) { const R = rng(103);
    for (const s of [-1, 1]) for (const [z0, z1] of [[-3.74, -3.1], [-3.1, -2.36], [-2.36, -1.62], [-1.62, -0.98]]) {  // 两舷的斜撑
      b.beam(V(s * 1.0, -0.5, z0), V(s * 1.0, -0.18, z1), 0.03, PART.MECH, 0.35); b.beam(V(s * 1.0, 0.5, z0), V(s * 1.0, 0.18, z1), 0.03, PART.MECH, 0.35); }
    for (let i = 0; i < 26; i++) { const a = 6.2832 * R(), r = 0.2 + 0.05 * R(), z0 = -3.7 + 2.2 * R(); b.beam(V(r * Math.cos(a), r * Math.sin(a), z0), V(r * Math.cos(a), r * Math.sin(a), z0 + 0.3 + 0.6 * R()), 0.012 + 0.012 * R(), PART.MECH, R()); }   // 脊梁上的管线
  }

  // ── 发动机：一个主喷口，四个副喷口。喷口是薄壳，里面单独一层会发光的内壁 ──
  const bell = (cx, cy, rT, rE, len) => {
    if (!L) {
      b.cyl(V(cx, cy, -5.3 - len / 2), Z, rE, rT, len, 6, PART.BELL, 0.45);
      return;
    }
    const n = [3, 6, 12][L], pts = [], inner = [];
    for (let i = 0; i <= n; i++) { const t = i / n, r = rT + (rE - rT) * (1 - Math.pow(1 - t, 2.2)); pts.push(new THREE.Vector2(r, t * len)); inner.push(new THREE.Vector2(r * 0.93, t * len)); }
    const m = new THREE.Matrix4().makeTranslation(cx, cy, -5.3).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
    b.geo(new THREE.LatheGeometry(pts, seg), m, PART.BELL, 0.5); b.geo(new THREE.LatheGeometry(inner, seg), m, PART.GLOW, 0.5);
    b.geo(new THREE.CircleGeometry(rT * 0.95, seg), new THREE.Matrix4().makeTranslation(cx, cy, -5.3), PART.GLOW, 1);
    if (L > 0) for (const t of [0.25, 0.5, 0.75, 0.98]) { const r = rT + (rE - rT) * (1 - Math.pow(1 - t, 2.2));
      b.geo(new THREE.TorusGeometry(r + 0.012, 0.014, 5, seg), new THREE.Matrix4().makeTranslation(cx, cy, -5.3 - t * len), PART.MECH, 0.3); }
    if (hero) for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3 + 0.3; b.beam(V(cx + (rT + 0.14) * Math.cos(a), cy + (rT + 0.14) * Math.sin(a), -5.3), V(cx + (rT + 0.02 + (rE - rT) * 0.75) * Math.cos(a), cy + (rT + 0.02 + (rE - rT) * 0.75) * Math.sin(a), -5.3 - len * 0.45), 0.022, PART.MECH, 0.4); }
  };
  bell(0, 0, 0.2, 0.54, 0.95);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) bell(sx * 0.66, sy * 0.46, 0.11, 0.27, 0.62);
  if (hero) b.scatter(V(-0.9, 0.68, -5.302), V(0.9, 0.68, -5.302), V(0.9, -0.68, -5.302), V(-0.9, -0.68, -5.302), 260, 0.05, rng(104), V(0, 0, -1));
  lamps.push({ p: V(0, 0, -6.35), c: [0.4, 0.62, 1.0], r: 0.45, px: 1.3, run: 1 });

  // ── 背面的上层建筑：三层，四壁是一排排舷窗，最上面是舰桥；后面一根桅杆 ──
  const d0 = deckY(0);
  { const R = rng(113);
    b.pbox(V(0, d0 + 0.08, 0.0), 0.62, 0.2, 1.9, 0.5, 0.02, R, smallW);
    b.pbox(V(0, d0 + 0.26, -0.1), 0.44, 0.18, 1.2, 0.62, 0.02, R, smallW);
    b.pbox(V(0, d0 + 0.42, 0.18), 0.34, 0.14, 0.56, 0.7, 0.02, R, small);
  }
  if (L > 0) {
    b.box(0, d0 + 0.435, 0.462, 0.3, 0.024, 0.03, PART.GLASS, 0.55);                                    // 舰桥：正面和两侧各一排窗
    for (const s of [-1, 1]) b.box(s * 0.171, d0 + 0.435, 0.24, 0.03, 0.024, 0.4, PART.GLASS, 0.5);
    b.box(0, d0 + 0.4, -0.5, 0.22, 0.1, 0.32, PART.MECH, 0.5, 0.01);
    b.cyl(V(0, d0 + 0.75, -0.5), Y, 0.014, 0.008, 0.62, 6, PART.MECH, 0.4); b.box(0, d0 + 0.9, -0.5, 0.34, 0.012, 0.012, PART.MECH, 0.4); b.box(0, d0 + 0.8, -0.5, 0.012, 0.012, 0.3, PART.MECH, 0.4);
    b.cyl(V(0, d0 + 0.56, -0.12), Y, 0.02, 0.085, 0.05, 12, PART.PLATE, 0.8);                           // 雷达
    for (const s of [-1, 1]) b.cyl(V(s * 0.12, d0 + 0.62, 0.3), Y, 0.006, 0.003, 0.26, 5, PART.MECH, 0.3);
  }
  if (hero) { const R = rng(105);
    b.scatter(V(-0.3, d0 + 0.181, -0.94), V(0.3, d0 + 0.181, -0.94), V(0.3, d0 + 0.181, 0.94), V(-0.3, d0 + 0.181, 0.94), 420, 0.03, R, Y);
    b.scatter(V(-0.21, d0 + 0.351, -0.69), V(0.21, d0 + 0.351, -0.69), V(0.21, d0 + 0.351, 0.49), V(-0.21, d0 + 0.351, 0.49), 420, 0.025, R, Y);
  }
  lamps.push({ p: V(0, d0 + 1.08, -0.5), c: [0.75, 0.88, 1.0], r: 0.02, px: 1.0, run: 0 });

  // ── 背上的主炮脊：从上层建筑一直伸到舰首，一级一级矮下去 ──
  for (let z = 1.25; z < 4.5; z += 0.5) b.box(0, deckY(z) + 0.025, z, 0.2 - 0.012 * z, 0.11, 0.5, PART.PLATE, 0.4 + 0.07 * ((z * 2) % 3), 0.012);
  { const R = rng(106);
    for (const z of [1.45, 2.15, 2.85]) for (const s of [-1, 1]) b.turret(V(s * 0.3, deckY(z) + 0.02, z), Y, Z, R);
    for (const [x, z] of [[0.3, -0.72], [0.4, 1.98], [0.26, 3.3]]) for (const s of [-1, 1]) b.turret(V(s * x, keelY(z) - 0.02, z), V(0, -1, 0), Z, R);
    for (const s of [-1, 1]) b.turret(V(s * 0.4, 0.74, -4.5), Y, V(0, 0, -1), R);
  }

  // ── 两舷的炮座，各两门主炮 ──
  for (const s of [-1, 1]) { const x = s * (halfW(1.1) + 0.07);
    b.pbox(V(x, 0.02, 1.1), 0.24, 0.34, 1.4, 0.45, 0.02, rng(130 + s), small);
    for (const y of [-0.05, 0.09]) { b.cyl(V(x + s * 0.03, y, 2.15), Z, 0.02, 0.016, 0.75, 8, PART.MECH, 0.3); if (L > 0) b.cyl(V(x + s * 0.03, y, 2.5), Z, 0.026, 0.026, 0.07, 8, PART.MECH, 0.5); }
  }

  // ── 腹面：一座两层的腹部舱段（机库和下层甲板），两片垂下去的天线板，往前一道龙骨炮脊。太阳照着的是这一面，要有东西投影子 ──
  const k1 = keelY(0.7);
  { const R = rng(114);
    b.pbox(V(0, k1 - 0.06, 0.7), 0.56, 0.24, 2.4, 0.48, 0.02, R, smallW);
    b.pbox(V(0, k1 - 0.23, 0.5), 0.36, 0.12, 1.2, 0.58, 0.02, R, smallW);
    for (const s of [-1, 1]) {
      b.cyl(V(s * 0.07, k1 - 0.262, 1.75), Z, 0.03, 0.022, 1.5, 10, PART.MECH, 0.3); if (L > 0) b.cyl(V(s * 0.07, k1 - 0.262, 2.46), Z, 0.036, 0.036, 0.1, 10, PART.MECH, 0.5);   // 腹部的两门主炮，炮管伸到识别带底下
      if (L > 0) b.box(s * 0.286, k1 - 0.1, 1.15, 0.008, 0.05, 0.62, PART.GLASS, 0.1); }                                                                                              // 机库口：两舷各一道
    b.box(0, k1 - 0.262, 1.02, 0.26, 0.09, 0.2, PART.PLATE, 0.5, 0.01);                                                                                                               // 炮座
    b.box(0, k1 - 0.34, -0.25, 0.05, 0.16, 0.3, PART.PLATE, 0.5, 0.008);                                                                                                               // 一座矮的传感器塔
    if (L > 0) { b.cyl(V(0, k1 - 0.4, 0.05), V(0, -1, 0.25).normalize(), 0.01, 0.004, 0.34, 6, PART.MECH, 0.3); for (const s of [-1, 1]) b.cyl(V(s * 0.15, k1 - 0.35, 0.6), V(0, -1, 0), 0.006, 0.003, 0.22, 5, PART.MECH, 0.3); }
    if (hero) b.scatter(V(-0.16, k1 - 0.291, -0.05), V(0.16, k1 - 0.291, -0.05), V(0.16, k1 - 0.291, 1.05), V(-0.16, k1 - 0.291, 1.05), 420, 0.025, R, V(0, -1, 0));
  }
  for (let z = 3.35; z < 4.9; z += 0.5) b.box(0, keelY(z) - 0.02, z, 0.18 - 0.014 * z, 0.1, 0.5, PART.PLATE, 0.4 + 0.07 * ((z * 2) % 3), 0.012);
  if (hero) { const R = rng(107);
    for (const [x0, x1, z0, z1] of [[-0.44, -0.3, -0.5, 1.9], [0.3, 0.44, -0.5, 1.9], [-0.3, 0.3, -0.85, -0.52]]) b.scatter(V(x0, keelY(z0) - 0.001, z0), V(x1, keelY(z0) - 0.001, z0), V(x1, keelY(z1) - 0.001, z1), V(x0, keelY(z1) - 0.001, z1), 420, 0.03, R, V(0, -1, 0));
  }

  // ── 舰首：两根并排的导轨，中间是炮口 ──
  for (const s of [-1, 1]) { b.box(s * 0.135, 0, 5.75, 0.1, 0.2, 1.3, PART.PLATE, 0.55, 0.015); if (L > 0) b.box(s * 0.081, 0, 6.2, 0.008, 0.03, 0.22, PART.GLASS, 0.5); }
  if (L > 0) { for (const z of [5.25, 5.7, 6.15]) for (const s of [-1, 1]) b.box(0, s * 0.09, z, 0.3, 0.022, 0.07, PART.MECH, 0.4, 0.005);
    for (const s of [-1, 1]) b.cyl(V(s * 0.24, 0.1, 5.5), Z, 0.007, 0.003, 0.8, 5, PART.MECH, 0.3); }
  lamps.push({ p: V(0, 0.02, 6.42), c: [1.0, 0.96, 0.88], r: 0.04, px: 1.2, run: 0 });

  superstructure(b, type, lamps, small);

  // ── 舰上自己的照明：一盏盏射灯在舰体上打出一块块亮斑，亮斑之间是黑的。背光的一面全靠它们、舷窗和太阳擦出的亮边才看得见 ──
  // 每盏：位置、照射方向、光锥半角的余弦、颜色、强度
  const F = (p, d, cos, c, i) => floods.push({ p: V(...p), d: V(...d).normalize(), cos, c, i });
  const WARM = [1.0, 0.88, 0.7], COOL = [0.72, 0.85, 1.0];
  F([0, d0 + 0.3, 1.55], [0, 0.12, -1], 0.72, WARM, 1.0);                                                // 照上层建筑的正面
  F([0, d0 + 0.66, 0.3], [0, -0.8, 1], 0.7, COOL, 0.8);                                                  // 从舰桥顶上照前甲板
  F([0, d0 + 0.98, -0.5], [0, -1, -0.55], 0.62, COOL, 0.7);                                              // 从桅杆上照上层建筑的后半截
  for (const s of [-1, 1]) {
    F([s * 0.9, 0.82, 3.3], [-s * 0.5, -0.8, -0.45], 0.74, WARM, 1.0);                                   // 照识别带
    F([s * 0.62, 0.98, 1.85], [-s * 0.35, -1, 0.15], 0.76, WARM, 0.7);                                   // 照背甲板
    F([s * 1.42, 0.68, -1.2], [-s * 0.5, -0.55, -0.66], 0.8, WARM, 1.2);                                 // 照舷号
    F([s * 1.32, 0.3, 0.2], [-s, -0.25, 0.55], 0.72, COOL, 0.7);                                         // 照两舷的炮座
    F([s * 1.35, 0.8, -3.95], [-s * 0.6, -0.6, -0.5], 0.7, COOL, 0.9);                                   // 照动力段
  }
  F([0, k1 - 0.52, 2.95], [0, 1, -0.7], 0.72, WARM, 0.9);                                                // 照腹部的舷号
  F([0, 0.5, 4.7], [0, -0.6, 1], 0.7, COOL, 0.6);                                                        // 照舰首的导轨

  // 整体转成舰首朝 +y、背面朝 -z：(x, y, z) → (x, z, -y)
  const n = b.pos.length / 3, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[3 * i] = b.pos[3 * i]; pos[3 * i + 1] = b.pos[3 * i + 2]; pos[3 * i + 2] = -b.pos[3 * i + 1]; nor[3 * i] = b.nor[3 * i]; nor[3 * i + 1] = b.nor[3 * i + 2]; nor[3 * i + 2] = -b.nor[3 * i + 1]; }
  const turn = (v) => V(v.x, v.z, -v.y);
  return { count: n, pos, nor, part: new Float32Array(b.part), tone: new Float32Array(b.tone), surf: new Float32Array(b.surf), dim: new Float32Array(b.dim), ao: new Float32Array(n).fill(1),
    lamps: lamps.map((l) => ({ ...l, p: turn(l.p) })), floods: floods.map((f) => ({ ...f, p: turn(f.p), d: turn(f.d) })) };
}
