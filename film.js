// 《水滴》的全部 3D 画面：2015 艘战舰排成的一面"墙"、一枚镜面水滴、一个队列接一个队列的核聚变火球。
// 每一帧只由时间 t 决定（HyperFrames 逐帧 seek），不用 requestAnimationFrame、计时器和 Math.random。
// 每艘战舰什么时候被击穿、什么时候爆炸，都是开头一次算好的，着色器里只看时间，所以任意跳到哪一秒画面都一样。
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { buildShip, HULL } from "./ship.js";
import { LOOKDEV } from "./lookdev.js";

// ── 时间表（秒）。字幕、声音都跟这张表走 ──
export const T = { fleet: 0, drop: 12, zoom: 26, aim: 38, ignite: 40, go: 42, slow: 44.2, turn: 45, strike: 46, row1: 58, alarm: 60, laser: 63.6, face: 86, leave: 89.6, card: 91, total: 100 };
// ── 阵列：长边 100 艘、宽边 20 艘，竖着的一面墙（x 是长边，y 是宽边）；战舰立在墙面里，舰首朝 +y；另有 15 艘在阵列外 ──
// 1 个单位 = 100 米。战舰长 12（1.2 千米），舰距压缩到 46（原著是 20 千米，照实画只能看见一片小点）
export const COLS = 100, ROWS = 20, EXTRA = 15, N = COLS * ROWS + EXTRA, ESC = 2, NH = N - ESC, DX = 46, DY = 46, ZT = 2; // ESC：逃出去的两艘；ZT：水滴从舰体后三分之一处横穿（舰体中点往舰尾 2 个单位）
const W = 1920, H = 1080;
let seed = 5231;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.2832 * rnd());
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const V = (x, y, z) => new THREE.Vector3(x, y, z), TMP = V(), TMP2 = V();
const lower = (arr, x) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= x) lo = m + 1; else hi = m; } return lo; }; // 有几个数不大于 x

// ── 战舰。从正面（-z 一侧）看：第 0 列在最左，第 0 队列在最下；逃出去的两艘在右上角，和水滴隔着整个阵列 ──
const ships = [];
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) ships.push({ r, c, base: V((49.5 - c) * DX, (r - 9.5) * DY, 0), esc: r === ROWS - 1 && c >= COLS - ESC });
// 阵列外的 15 艘：第一艘是开场第二个镜头的前景，其余的散在阵列上下和两头
for (let i = 0; i < EXTRA; i++) { const a = rnd(), b = rnd(), d = -120 - 380 * rnd(), e = rnd();
  ships.push({ r: -1, c: i, esc: false, base: i === 0 ? V(3218.4, -58.9, -1516.6) : i % 3 === 0 ? V((a - 0.5) * 4200, 640 + 240 * b, d) : i % 3 === 1 ? V((a - 0.5) * 4200, -640 - 240 * b, d) : V((a < 0.5 ? -1 : 1) * (2500 + 300 * b), (e - 0.5) * 700, d) }); }
// 水滴经过的顺序：一个队列打到头，掉头打上面一个队列；阵列外的 15 艘留到最后
const order = [];
for (let r = 0; r < ROWS; r++) for (let i = 0; i < COLS; i++) { const s = ships[r * COLS + (r % 2 ? COLS - 1 - i : i)]; if (!s.esc) order.push(s); }
ships.filter((s) => s.r < 0).sort((a, b) => b.base.x - a.base.x).forEach((s) => order.push(s));
// 第 k 艘什么时候被击穿：头 8 艘一艘一艘来（和原著的节奏差不多），之后越来越快（片中时间是压缩的）
const TURNS = { 99: 0.42, 199: 0.36, 299: 0.32 };                                                     // 打穿一个队列后空飞一段、锐角掉头花的时间
const gap = (k) => (k < 7 ? 0.75 : k < 99 ? 6.75 * (Math.pow((k - 6) / 93, 0.625) - Math.pow((k - 7) / 93, 0.625)) : 18 * (Math.pow((k - 98) / (NH - 99), 0.8) - Math.pow((k - 99) / (NH - 99), 0.8)));
let clock = T.strike;
order.forEach((s, k) => { s.k = k; s.hit = clock; s.boom = clock + (k < 8 ? 1.4 : Math.max(0.45, 1.4 - (k - 8) * 0.02)); clock += gap(k) + (TURNS[k] || 0); });
// 逃：头两个队列来不及动；其余的拉响警报后把舰首转向各自的方向、加速四散；逃出去的两艘早有准备，加速度大得多（约 110 个 g）
ships.forEach((s) => {
  s.alarm = s.esc ? 61.5 : s.r === 0 || s.r === 1 ? 1e6 : T.alarm + 4 * rnd();
  s.drift = (s.esc ? V(-0.35, 0.7, -0.6) : V((rnd() - 0.5) * 1.6, 0.25 + 0.9 * rnd(), (rnd() - 0.5) * 2.2)).normalize().multiplyScalar(0.5 * (s.esc ? 11 : 1.5 + 3.5 * rnd()));
  s.seed = rnd(); if (s.esc) s.hit = s.boom = 1e6;
});
const posAt = (s, t, out) => out.copy(s.base).addScaledVector(s.drift, Math.max(0, Math.min(t, s.hit) - s.alarm) ** 2);   // 被击穿后就停在原地
const turnAt = (s, t, v) => {                                                                         // 舰体坐标里的一个点，随战舰转向后在哪（和着色器里的 turn 是同一个算法）
  const d = TMP.copy(s.drift).normalize(), sn = Math.hypot(d.x, d.z); if (sn < 1e-4) return v;
  return v.applyAxisAngle(TMP2.set(d.z / sn, 0, -d.x / sn), Math.atan2(sn, d.y) * smooth((Math.min(t, s.hit) - s.alarm) / 2.5));
};
order.forEach((s) => { s.B = posAt(s, s.hit, V()); s.P = turnAt(s, s.hit, V(0, -ZT, 0)).add(s.B); });
const byBoom = order.slice().sort((a, b) => a.boom - b.boom), booms = byBoom.map((s) => s.boom), LAST = order[NH - 1].hit;

// ── 水滴的路线：静止 → 直线飞到阵列一角外 → 30 度锐角折回 → 一艘接一艘穿过去 → 滑行停下 → 掉头飞向太阳。所有转向都是折角 ──
// 太阳在舰队背后：从水滴这边看过去，战舰是逆光的剪影
const SUN = V(-0.86, 0.1, 0.5).normalize(), D0 = V(0, 0, -1280);
const TURNP = order[0].P.clone().add(V(61, 0, 0)), AIM = TURNP.clone().sub(D0).normalize(), SLOWP = TURNP.clone().addScaledVector(AIM, -48.8);
const way = [{ t: T.slow, p: SLOWP }, { t: T.turn, p: TURNP }];
order.forEach((s, k) => { way.push({ t: s.hit, p: s.P }); if (TURNS[k]) way.push({ t: s.hit + TURNS[k] * 0.5, p: s.P.clone().addScaledVector(s.P.clone().sub(order[k - 1].P).normalize(), 184) }); });
const wayT = way.map((w) => w.t), RESTP = V(260, 40, -240), EXIT_DIR = RESTP.clone().sub(order[NH - 1].P).normalize();   // 打完最后一艘，滑到阵列正面中间停下
function dropPos(t, out) {
  if (t <= T.go) return out.copy(D0);
  if (t < T.slow) return out.copy(D0).lerp(SLOWP, Math.pow((t - T.go) / (T.slow - T.go), 2.2));
  if (t >= LAST) { if (t > T.leave) return out.copy(RESTP).addScaledVector(SUN, 420 * (t - T.leave) ** 2); const u = Math.min(1, (t - LAST) / 3); return out.copy(order[NH - 1].P).lerp(RESTP, u * (2 - u)); }
  const i = Math.max(1, Math.min(way.length - 1, lower(wayT, t))), a = way[i - 1], b = way[i];
  return out.copy(a.p).lerp(b.p, (t - a.t) / (b.t - a.t));
}
const REST0 = V(-1, 0, 0), QAIM = new THREE.Quaternion().setFromUnitVectors(REST0, AIM), QSUN = new THREE.Quaternion().setFromUnitVectors(EXIT_DIR, SUN), QT = new THREE.Quaternion();
function dropDir(t, out) {                                                                            // 头朝哪：出发前慢慢转过去对准阵列的一角；打完后转向太阳
  if (t <= T.go) { QT.identity().slerp(QAIM, smooth((t - T.aim) / (T.go - T.aim - 0.4))); return out.copy(REST0).applyQuaternion(QT); }
  if (t >= LAST + 3) { if (t > T.leave) return out.copy(SUN); QT.identity().slerp(QSUN, smooth((t - T.face) / (T.leave - T.face - 0.4))); return out.copy(EXIT_DIR).applyQuaternion(QT); }
  dropPos(t + 0.01, out).sub(dropPos(t - 0.01, TMP));
  return out.lengthSq() > 1e-12 ? out.normalize() : out.copy(AIM);
}

// ── 渲染器。远景（星空、舰队、火球）和近景（水滴本体）分两层画，各用各的景深范围 ──
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById("stage"), antialias: false, preserveDrawingBuffer: true });
renderer.setSize(W, H, false); renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const far = new THREE.Scene(), near = new THREE.Scene();
far.background = new THREE.Color(0, 0, 0);
const camera = new THREE.PerspectiveCamera(40, W / H, 1, 60000), nearCam = new THREE.PerspectiveCamera(40, W / H, 0.002, 80);
const GLSL = `
  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float hash3(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float noise3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise3(p); p = p * 2.03 + vec3(17.1, 3.7, 9.2); a *= 0.5; } return s; }
`;
const LIGHTS = [0, 1, 2, 3].map(() => new THREE.Vector4());
// uPx：距离 1 处一个像素有多宽；uSky、uLamp、uFire：给镜面里的倒影单独调亮度用
const U = { uTime: { value: 0 }, uSun: { value: SUN }, uPx: { value: 0.0006 }, uSky: { value: 1 }, uLamp: { value: 1 }, uFire: { value: 1 }, uLp: { value: LIGHTS },
  uT0: { value: 0 }, uT1: { value: 0.5 / 30 }, uVP0: { value: new THREE.Matrix4() }, uVP1: { value: new THREE.Matrix4() }, uVPon: { value: 0 },   // 这一帧快门打开、关上的时刻，和那两个时刻镜头的投影矩阵（uVPon = 0 时不用，按当前镜头算）
  uHalf: { value: new THREE.Vector2(W / 2, H / 2) } };                                                 // uHalf：画面的半宽半高（像素）
const inst = (arr, n) => new THREE.InstancedBufferAttribute(new Float32Array(arr), n);

// ── 星空、银河、太阳：都跟着镜头走。银河最亮的一段也在舰队背后 ──
const sky = new THREE.Group(), band = new THREE.Group(); sky.add(band); far.add(sky);
const CORE = V(0.25, 0.1, 0.96).normalize(), GN = V().crossVectors(CORE, V(0.94, 0.342, 0)).normalize();
band.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(CORE, GN, V().crossVectors(CORE, GN)));   // 银河平面的朝向；银心在局部 +x
function stars(n, inBand) {
  const p = [], c = [], s = [];
  for (let i = 0; i < n; i++) {
    const lon = inBand && rnd() < 0.55 ? gauss() * 0.95 : 6.2832 * rnd(), lat = inBand ? gauss() * (0.1 + 0.08 * Math.exp(-lon * lon / 0.9)) : Math.asin(2 * rnd() - 1), b = Math.pow(rnd(), 6), w = rnd();
    p.push(19500 * Math.cos(lat) * Math.cos(lon), 19500 * Math.sin(lat), 19500 * Math.cos(lat) * Math.sin(lon));
    const lum = (inBand ? 0.4 : 0.55) + 5.5 * b; c.push(lum * (0.72 + 0.28 * w), lum * 0.86, lum * (1.0 - 0.34 * w)); s.push(1.15 + 2.3 * Math.sqrt(b));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("aCol", new THREE.Float32BufferAttribute(c, 3)); g.setAttribute("aSize", new THREE.Float32BufferAttribute(s, 1));
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: U, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    vertexShader: `attribute vec3 aCol; attribute float aSize; uniform float uSky; varying vec3 vCol; void main() { vCol = aCol * uSky; gl_PointSize = aSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vCol; void main() { gl_FragColor = vec4(vCol * smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)), 1.0); }` }));
  m.frustumCulled = false; return m;
}
sky.add(stars(9000, false)); band.add(stars(14000, true));
band.add(new THREE.Mesh(new THREE.SphereGeometry(19000, 64, 32), new THREE.ShaderMaterial({ uniforms: U, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying vec3 vDir; uniform float uSky; ${GLSL}
    void main() { vec3 d = normalize(vDir); float lat = asin(clamp(d.y, -1.0, 1.0)), lon = atan(d.z, d.x + step(abs(d.x) + abs(d.z), 0.00001) * 0.0001);
      float core = exp(-lon * lon / 0.9), w = 0.085 + 0.075 * core, prof = exp(-lat * lat / (2.0 * w * w));
      float clouds = fbm(d * 7.0 + 3.0), fine = fbm(d * 34.0), micro = fbm(d * 140.0 + 9.0);                                  // 三层云：大团、细纹、长焦镜头下才看得见的碎云
      float dust = smoothstep(0.42, 0.62, fbm(d * 9.0 + vec3(31.0, 5.0, 11.0)) * 0.55 + fbm(d * 26.0 + 7.0) * 0.3 + fbm(d * 95.0 + 2.0) * 0.15) * exp(-lat * lat / 0.00605);
      vec3 col = mix(vec3(0.4, 0.65, 0.92), vec3(1.0, 0.72, 0.51), clamp(core * 1.2 * exp(-lat * lat / 0.02), 0.0, 1.0));
      col *= prof * (0.4 + 0.75 * core) * (0.45 + 1.1 * clouds) * (0.7 + 0.6 * fine) * (0.72 + 0.56 * micro) * mix(vec3(1.0), vec3(0.3, 0.2, 0.14), dust);   // 尘埃带：暗，偏红褐
      // 云带的暗部留出星云纤维，冷色边光沿尘埃带两侧延伸。
      float lane = abs(lat + 0.14 * (clouds - 0.5) + 0.052 * (fine - 0.5));
      float veil = exp(-lane * 11.0) * smoothstep(0.3, 0.71, 0.6 * fine + 0.4 * micro);
      col *= (0.46 + 1.14 * smoothstep(0.24, 0.69, clouds)) * (1.0 - 0.75 * dust);
      col += vec3(0.17, 0.36, 0.51) * veil * (0.32 + 0.7 * (1.0 - core));
      gl_FragColor = vec4((col * 0.154 + vec3(0.00095, 0.002, 0.004)) * uSky, 1.0); }` })));
function glowTexture(stops) {
  const c = document.createElement("canvas"); c.width = c.height = 256; const x = c.getContext("2d"), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([o, a]) => g.addColorStop(o, `rgba(255,255,255,${a})`)); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// 太阳：在 20 个天文单位外，只是一颗极亮的星；一道很淡的横向光芒是镜头的味道
const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture([[0, 1], [0.03, 1], [0.06, 0.25], [0.18, 0.05], [0.5, 0.01], [1, 0]]), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
sun.material.color.setRGB(26, 24, 20); sun.position.copy(SUN).multiplyScalar(18000); sun.scale.setScalar(620); sky.add(sun);
const sunStreak = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture([[0, 1], [0.2, 0.3], [0.5, 0.06], [1, 0]]), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
sunStreak.material.color.setRGB(1.3, 1.7, 2.6); sunStreak.position.copy(sun.position); sunStreak.scale.set(5200, 34, 1); sky.add(sunStreak);

// ── 战舰：模型在 ship.js 里，三档细节。远景档 2015 艘全画；离镜头近的每帧换成中景档，最近的几艘换成特写档 ──
const CAP = [N, 220, 12], SHIP_LEN = 13;
const types = Object.values(HULL);
for (const ship of ships) ship.type = types[Math.floor(ship.seed * types.length)];
// 近景的选角固定。阵列远端与倒影沿用同一艘舰的外形。
ships[1060].type = HULL.LINE;
ships[2000].type = HULL.RING;
order[0].type = HULL.CROWN;
order[22].type = HULL.PORT;
order[1140].type = HULL.FORK;
ships[1998].type = HULL.RING;
ships[1999].type = HULL.PORT;
const models = types.map(type => [0, 1, 2].map(level => buildShip(level, type)));
const perShip = (geo, list) => { geo.setAttribute("aBase", inst(list.flatMap((s) => s.base.toArray()), 3)); geo.setAttribute("aDrift", inst(list.flatMap((s) => [...s.drift.toArray(), s.alarm]), 4)); geo.setAttribute("aTime", inst(list.flatMap((s) => [s.hit, s.boom]), 2)); };
// shipAt：这艘战舰此刻在哪；turn：舰体坐标里的一个向量，随战舰转向后朝哪（拉响警报后 2.5 秒内把舰首转向要逃的方向）
const DRIFT = `
  vec3 shipAt(vec3 base, vec4 drift, float hit) { float d = max(min(uTime, hit) - drift.w, 0.0); return base + drift.xyz * d * d; }
  vec3 turn(vec3 v, vec4 drift, float hit) { vec3 d = normalize(drift.xyz); float s = length(d.xz); if (s < 0.0001) return v;
    vec3 k = vec3(d.z, 0.0, -d.x) / s; float a = atan(s, d.y) * smoothstep(0.0, 2.5, min(uTime, hit) - drift.w), c = cos(a);
    return v * c + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - c); }`;

// 每个舰级单独烘焙日照和环境遮蔽。逃逸时按跟拍舰的实际朝向重投影。
const SHW = 2048, SHH = 4096;
const depthTarget = () => new THREE.WebGLRenderTarget(SHW, SHH, {
  format: THREE.RedFormat, depthTexture: new THREE.DepthTexture(SHW, SHH, THREE.UnsignedIntType),
});
const silhouettes = models.map(levels => new THREE.BufferGeometry()
  .setAttribute("position", new THREE.BufferAttribute(levels[2].pos, 3)));
const shadowCam = new THREE.OrthographicCamera(-2.8, 2.8, 7, -7, 10, 30);
shadowCam.position.copy(SUN).multiplyScalar(20); shadowCam.up.set(0, 1, 0); shadowCam.lookAt(0, 0, 0); shadowCam.updateMatrixWorld();
const shadowScene = new THREE.Scene();
const caster = new THREE.Mesh(silhouettes[0], new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
shadowScene.add(caster);
function renderShadow(type, target, cam) {
  caster.geometry = silhouettes[type];
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(shadowScene, cam);
  renderer.setRenderTarget(null);
  return target;
}
const shadows = types.map(type => renderShadow(type, depthTarget(), shadowCam));
const shadowMat = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(shadowCam.projectionMatrix).multiply(shadowCam.matrixWorldInverse);
const shadowRT2 = depthTarget(), shadowMat2 = new THREE.Matrix4();
const shadowCam2 = shadowCam.clone();
let shadowFor = null;
function shadowTurned(s) {
  if (!s) { UF.uShadowDir2.value.set(0, 0, 0); return; }
  const d = UF.uShadowDir2.value.copy(s.drift).normalize(); if (shadowFor === s) return; shadowFor = s;
  const sn = Math.hypot(d.x, d.z), sun = SUN.clone(); if (sn > 1e-4) sun.applyAxisAngle(V(d.z / sn, 0, -d.x / sn), -Math.atan2(sn, d.y));   // 太阳在这艘战舰的舰体坐标里朝哪
  shadowCam2.position.copy(sun).multiplyScalar(20); shadowCam2.up.set(0, 1, 0); if (Math.abs(sun.y) > 0.95) shadowCam2.up.set(1, 0, 0); shadowCam2.lookAt(0, 0, 0); shadowCam2.updateMatrixWorld();
  UF.uTurnHull.value = s.type;
  renderShadow(s.type, shadowRT2, shadowCam2);
  shadowMat2.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(shadowCam2.projectionMatrix).multiply(shadowCam2.matrixWorldInverse);
}

// 缝隙里的暗：从 32 个方向各拍一张深度图，数一数每个顶点朝外能看见多少天——沟里、机件之间、上层建筑脚下看见的少，就暗
function bakeAO(levels, type) {
  const SIZE = 896, K = 32, R = 7.2, rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const cam = new THREE.OrthographicCamera(-R, R, R, -R, 1, 40), buf = new Float32Array(SIZE * SIZE * 4), sc = new THREE.Scene(), d = V(), right = V(), up = V();
  sc.add(new THREE.Mesh(silhouettes[type], new THREE.ShaderMaterial({ side: THREE.DoubleSide,
    vertexShader: `varying float vD; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`, fragmentShader: `varying float vD; void main() { gl_FragColor = vec4(vD, 0.0, 0.0, 1.0); }` })));
  const acc = levels.map((s) => new Float32Array(s.count)), tot = levels.map((s) => new Float32Array(s.count)), tm = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping; renderer.setClearColor(0x000000, 0);
  for (let k = 0; k < K; k++) {
    const y = 1 - (2 * (k + 0.5)) / K, r = Math.sqrt(1 - y * y), a = k * 2.399963; d.set(r * Math.cos(a), y, r * Math.sin(a));
    cam.position.copy(d).multiplyScalar(20); cam.up.set(0, 1, 0); if (Math.abs(d.y) > 0.95) cam.up.set(1, 0, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc, cam); renderer.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, buf);
    const e = cam.matrixWorld.elements; right.set(e[0], e[1], e[2]); up.set(e[4], e[5], e[6]);
    levels.forEach((s, m) => { const p = s.pos, n = s.nor, A = acc[m], T = tot[m];
      for (let i = 0; i < s.count; i++) {
        const nx = n[3 * i], ny = n[3 * i + 1], nz = n[3 * i + 2], w = nx * d.x + ny * d.y + nz * d.z; if (w < 0.05) continue;
        const px = p[3 * i] + nx * 0.02, py = p[3 * i + 1] + ny * 0.02, pz = p[3 * i + 2] + nz * 0.02;
        const u = Math.floor(((px * right.x + py * right.y + pz * right.z) / R * 0.5 + 0.5) * SIZE), v = Math.floor(((px * up.x + py * up.y + pz * up.z) / R * 0.5 + 0.5) * SIZE);
        const z = u >= 0 && u < SIZE && v >= 0 && v < SIZE ? buf[4 * (v * SIZE + u)] : 0;
        T[i] += w; if (z === 0 || 20 - (px * d.x + py * d.y + pz * d.z) <= z + 0.035) A[i] += w;
      } });
  }
  levels.forEach((s, m) => { for (let i = 0; i < s.count; i++) s.ao[i] = tot[m][i] > 0 ? acc[m][i] / tot[m][i] : 1; });
  renderer.setRenderTarget(null); renderer.toneMapping = tm; renderer.setClearColor(0x000000, 1); rt.dispose();
}
models.forEach(bakeAO);

const floods = models[0][2].floods;
const NF = floods.length;
// uCam：战舰的位置是相对镜头存的（镜头贴着舰体飞时，几千个单位外的坐标精度不够，顶点会抖）
const UF = { ...U, uCam: { value: V() }, uTurnHull: { value: -1 }, uShadowMat: { value: shadowMat }, uShadowTexel: { value: new THREE.Vector2(1 / SHW, 1 / SHH) },
  uShadow2: { value: shadowRT2.depthTexture }, uShadowMat2: { value: shadowMat2 }, uShadowDir2: { value: V(0, 0, 0) },
  uFloodP: { value: floods.map((f) => new THREE.Vector4(f.p.x, f.p.y, f.p.z, f.i)) }, uFloodD: { value: floods.map((f) => new THREE.Vector4(f.d.x, f.d.y, f.d.z, f.cos)) }, uFloodC: { value: floods.map((f) => V(...f.c)) } };
// 冷灰、瓷白、钛蓝、赭铜、石墨五套涂装，舰级标识贯穿各档细节。
const palettes = [
  [[1, 1, 1], [0.58, 0.11, 0.035]],
  [[1.8, 1.9, 2.0], [0.07, 0.27, 0.38]],
  [[0.64, 0.83, 1.06], [0.78, 0.81, 0.85]],
  [[1.28, 1.07, 0.84], [0.69, 0.205, 0.036]],
  [[0.78, 0.85, 0.96], [0.61, 0.07, 0.024]],
];
const materials = types.map(type => new THREE.ShaderMaterial({
  uniforms: { ...UF, uHull: { value: type }, uShadow: { value: shadows[type].depthTexture },
    uPaint: { value: V(...palettes[type][0]) }, uStripe: { value: V(...palettes[type][1]) } },
  side: THREE.DoubleSide,
  vertexShader: `attribute vec3 aBase; attribute vec4 aDrift, aSurf; attribute vec2 aTime, aDim; attribute float aSeed, aPart, aTone, aAO; uniform float uTime; uniform vec3 uCam, uShadowDir2; uniform float uHull, uTurnHull;
    varying vec3 vLocal, vNl, vW; varying vec2 vTime, vDim; varying vec4 vSurf, vRot; varying float vSeed, vRun, vPart, vTone, vAO, vTurn, vSh2; ${DRIFT}
    void main() { vLocal = position; vNl = normal; vTime = aTime; vSeed = aSeed; vPart = aPart; vTone = aTone; vAO = aAO; vSurf = aSurf; vDim = aDim;
      vRun = smoothstep(0.0, 1.5, uTime - aDrift.w) * step(uTime, aTime.x); vTurn = smoothstep(0.0, 2.5, min(uTime, aTime.x) - aDrift.w);
      vec3 d = normalize(aDrift.xyz); float s = length(d.xz), a = s < 0.0001 ? 0.0 : atan(s, d.y) * vTurn; vSh2 = float(uHull == uTurnHull) * step(0.99995, dot(d, uShadowDir2)) * step(0.999, vTurn); vRot = vec4(s < 0.0001 ? vec2(1.0, 0.0) : vec2(d.z, -d.x) / s, cos(a), sin(a));   // 这艘战舰转了多少：转轴和角度，片元里用它把法线转过去
      vec3 rel = shipAt(aBase, aDrift, aTime.x) + turn(position, aDrift, aTime.x) * step(uTime, aTime.y + 1.5) + (uCam - cameraPosition);   // 爆炸 1.5 秒后，熔化的舰体炸开
      vW = rel + cameraPosition; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * rel, 1.0); }`,
  fragmentShader: `varying vec3 vLocal, vNl, vW; varying vec2 vTime, vDim; varying vec4 vSurf, vRot; varying float vSeed, vRun, vPart, vTone, vAO, vTurn, vSh2;
    uniform vec3 uSun, uPaint, uStripe; uniform float uTime; uniform vec4 uLp[4]; uniform sampler2D uShadow, uShadow2; uniform mat4 uShadowMat, uShadowMat2; uniform vec2 uShadowTexel;
    uniform vec4 uFloodP[${NF}], uFloodD[${NF}]; uniform vec3 uFloodC[${NF}]; ${GLSL}
    const vec3 FILL = vec3(0.50, 0.30, -0.81);                                                        // 补光：从阵列正面来，很弱，偏蓝，背光的一面才不至于全黑
    float ggx(vec3 n, vec3 v, vec3 l, float rough, float f0) {                                        // 高光：越光滑的面，亮点越小越亮
      vec3 h = normalize(v + l); float nh = max(dot(n, h), 0.0), nv = max(dot(n, v), 0.001), nl = max(dot(n, l), 0.0), a = rough * rough, a2 = a * a, q = nh * nh * (a2 - 1.0) + 1.0;
      float k = (rough + 1.0) * (rough + 1.0) / 8.0, g = 1.0 / ((nv * (1.0 - k) + k) * (nl * (1.0 - k) + k));
      return a2 / (3.14159 * q * q) * g * (f0 + (1.0 - f0) * pow(1.0 - max(dot(h, v), 0.0), 5.0)) * 0.25 * nl; }
    float shadowAt(sampler2D map, mat4 m, vec3 p, vec3 n, float ndl) {                                                       // 影子的边缘：查周围 16 个点，按远近加权，边是软的、不是一格一格的
      vec4 sc = m * vec4(p + n * (0.0015 + 0.004 * (1.0 - ndl)), 1.0); vec2 t = sc.xy / uShadowTexel - 0.5, f = fract(t), b = (floor(t) + 0.5) * uShadowTexel; float z = sc.z - 0.00012, s = 0.0;
      for (int i = -1; i <= 2; i++) for (int j = -1; j <= 2; j++)
        s += (i == -1 ? 1.0 - f.x : i == 2 ? f.x : 1.0) * (j == -1 ? 1.0 - f.y : j == 2 ? f.y : 1.0) * step(z, texture2D(map, b + vec2(float(i), float(j)) * uShadowTexel).r);
      return s / 9.0; }
    vec3 turnF(vec3 v, float sgn) { vec3 k = vec3(vRot.x, 0.0, vRot.y); return v * vRot.z + cross(k, v) * vRot.w * sgn + k * dot(k, v) * (1.0 - vRot.z); }   // 舰体坐标 ↔ 世界坐标（sgn = -1 是反过来）
    // 把一块板再分成几小块：q 是板内的 0–1 坐标，dim 是板的宽和长，id 是这块板的随机数。分完三样都换成小块自己的
    void split(inout vec2 q, inout vec2 dim, inout float id, float cell) {
      vec2 n = max(vec2(1.0), floor(dim / cell * (0.6 + 0.8 * vec2(hash(vec2(id, 1.3)), hash(vec2(id, 2.7)))) + 0.5));
      q *= n; q.x += 0.5 * step(0.6, hash(vec2(id, 4.1))) * mod(floor(q.y), 2.0);
      id = hash(floor(q) * 0.731 + id * 91.3 + 0.17); q = fract(q); dim /= n; }
    float rect(vec2 q, vec2 a, vec2 b, vec2 w) { vec2 s = smoothstep(a - w, a + w, q) * (1.0 - smoothstep(b - w, b + w, q)); return s.x * s.y; }
    float digit(vec2 q, int n, vec2 w) {                                                              // 一个模板喷出来的数字：七段，段和段之间留着断口
      int m = n == 0 ? 63 : n == 1 ? 6 : n == 2 ? 91 : n == 3 ? 79 : n == 4 ? 102 : n == 5 ? 109 : n == 6 ? 125 : n == 7 ? 7 : n == 8 ? 127 : 111;
      float t = 0.17, tx = 0.3, g = 0.045, s = 0.0;
      if ((m & 1) != 0) s += rect(q, vec2(g * 2.0, 1.0 - t), vec2(1.0 - g * 2.0, 1.0), w);
      if ((m & 2) != 0) s += rect(q, vec2(1.0 - tx, 0.5 + g), vec2(1.0, 1.0 - g), w);
      if ((m & 4) != 0) s += rect(q, vec2(1.0 - tx, g), vec2(1.0, 0.5 - g), w);
      if ((m & 8) != 0) s += rect(q, vec2(g * 2.0, 0.0), vec2(1.0 - g * 2.0, t), w);
      if ((m & 16) != 0) s += rect(q, vec2(0.0, g), vec2(tx, 0.5 - g), w);
      if ((m & 32) != 0) s += rect(q, vec2(0.0, 0.5 + g), vec2(tx, 1.0 - g), w);
      if ((m & 64) != 0) s += rect(q, vec2(g * 2.0, 0.5 - t * 0.5), vec2(1.0 - g * 2.0, 0.5 + t * 0.5), w);
      return min(s, 1.0); }
    float number(vec2 t, float seed, vec2 w) {                                                        // 舷号：三位数，每艘不一样。t.x 是 0–3（三个字），t.y 是 0–1
      if (t.x <= 0.0 || t.x >= 3.0 || t.y <= -0.1 || t.y >= 1.1) return 0.0;
      int num = 100 + int(floor(seed * 899.0)), i = int(floor(t.x)), d = i == 0 ? num / 100 : i == 1 ? (num / 10) % 10 : num % 10;
      return digit(vec2(fract(t.x) / 0.72, t.y), d, vec2(w.x / 0.72, w.y)); }
    void main() {
      vec3 nl = normalize(vNl), p = vLocal, v = normalize(cameraPosition - vW), alb = vec3(0.2), emi = vec3(0.0); float rough = 0.6, f0 = 0.05, part = vPart, H = 0.0, seamM = 0.0, pid = 0.5, rimK = 1.0;
      vec3 dpx = dFdx(p), dpy = dFdy(p); float px = max(length(dpx), length(dpy)) + 1e-7;              // px：一个像素在舰体上有多宽。比它细的东西不画
      vec2 uv = vSurf.xy, pl = vSurf.zw, dim = vDim; bool skin = pl.x > -1.5;                          // uv：沿舰长、沿截面的坐标；pl：一块装甲板里的 0–1 坐标；dim：这块板的宽和长
      if (!skin) uv = abs(nl.y) > 0.7 ? p.xz : vec2(p.y, abs(nl.x) > abs(nl.z) ? p.z : p.x);
      vec2 fuv = fwidth(uv); bool plate = part < 0.5 || part > 9.5, mech = part > 1.5 && part < 2.5;
      if (plate || mech) {                                                                            // 装甲板和机件：板里再分小板，小板里再分，一共三层；每层都有缝，缝的两沿一边亮一边暗
        float tone = vTone, dark = 0.0, vary = 0.0, rv = 0.0, accent = 0.0, id = vTone; vec2 q = pl;
        if (pl.x < -0.5) {                                                                            // 中景、远景档和盒子上没有一块块的板：按格子画出来
          vec2 cs = mech ? vec2(0.07, 0.05) : vec2(0.22, 0.15), g = uv / cs; g.y += 0.5 * mod(floor(g.x), 2.0);
          float lod0 = smoothstep(2.0, 5.0, cs.y / px), lw = mech ? 0.0012 : 0.004; q = fract(g).yx; dim = cs.yx; id = hash(floor(g) + 3.7); if (!mech) tone = mix(0.5, id, lod0);
          float e = min(min(q.x, 1.0 - q.x) * dim.x, min(q.y, 1.0 - q.y) * dim.y), w = max(lw, 1.3 * px), m = smoothstep(0.0, w, e);
          H -= lod0 * lw * (1.0 - m); dark += lod0 * (lw / w) * (1.0 - m) * 0.6;
        } else { float e = min(min(q.x, 1.0 - q.x) * dim.x, min(q.y, 1.0 - q.y) * dim.y), w = max(0.0025, 1.3 * px), m = smoothstep(0.0, w, e);   // 特写档的板是真的几何体：只把板边磨圆一点
          H -= 0.002 * (0.0025 / w) * (1.0 - m); dark += 0.22 * (0.0025 / w) * (1.0 - m); }
        pid = id;
        for (int k = mech ? 1 : 0; k < 3; k++) {
          float cell = k == 0 ? 0.06 : k == 1 ? 0.019 : 0.006, lw = k == 0 ? 0.0016 : k == 1 ? 0.0008 : 0.0004, lod = smoothstep(3.0, 7.0, cell / px);
          if (lod <= 0.0) break;
          split(q, dim, id, cell);
          float e = min(min(q.x, 1.0 - q.x) * dim.x, min(q.y, 1.0 - q.y) * dim.y), w = max(lw, 1.3 * px), m = smoothstep(0.0, w, e);
          H += lod * mix(-lw, (id - 0.5) * lw, m); dark += lod * (lw / w) * (1.0 - m) * 0.38; vary += lod * (id - 0.5) * (k == 0 ? 0.08 : 0.04); rv += lod * (fract(id * 13.7) - 0.5) * 0.12;
          if (k == 1 && id < 0.07) { float ns = max(2.0, floor(dim.y / 0.0032)), sl = smoothstep(0.35, 0.65, abs(fract(q.y * ns) - 0.5) * 2.0);          // 百叶：一排细槽
            float lv = lod * smoothstep(1.5, 3.5, dim.y / ns / px) * step(0.12, q.x) * step(q.x, 0.88); dark += lv * sl * 0.55; H -= lv * sl * 0.0012; vary -= lod * 0.12; }
          if (k == 1 && id > 0.988) accent = lod * (id > 0.9965 ? 2.0 : 1.0);                             // 零星几块刷了漆的小板：白的、黄的
        }
        float grime = smoothstep(0.42, 0.78, fbm(vec3(uv.x * 1.6, uv.y * 26.0, vSeed * 5.0)));          // 顺着舰体方向的拖痕
        if (mech) { alb = vec3(0.105, 0.108, 0.118) * (0.55 + 0.9 * vTone); f0 = 0.3; rough = 0.5;      // 机件：大多是深色金属，零星几件包着金箔或刷了白漆
          if (vTone > 0.975) { alb = vec3(0.42, 0.3, 0.1); f0 = 0.6; rough = 0.35; } else if (vTone < 0.05) alb = vec3(0.5, 0.5, 0.48); }
        else { float big = fbm(p * 1.4 + vSeed * 17.0), hue = fbm(p * 0.7 + vSeed * 31.0 + 9.0);                 // 大块的新旧不一：有的地方发白，有的地方发暗、偏褐
          alb = mix(vec3(0.118, 0.127, 0.146), vec3(0.15, 0.142, 0.13), smoothstep(0.35, 0.65, hue)) * (0.66 + 0.68 * big) * (0.95 + 0.1 * tone + (tone > 0.95 ? 0.14 : tone < 0.05 ? -0.2 : 0.0)) * (0.72 + 0.28 * smoothstep(-5.6, -3.4, p.y));   // 装甲板：深浅差得不多，偶尔一块新换的或烧过的
          rough = mix(0.38, 0.68, grime) + (fract(tone * 5.3) - 0.5) * 0.22; f0 = 0.09; }
        float shade = (1.0 + vary) * (1.0 - min(dark, 0.8)) * (1.0 - 0.3 * grime); alb *= shade; rough = clamp(rough + rv, 0.2, 0.9); seamM = min(dark, 1.0);
        if (accent > 0.0 && !mech) alb = mix(alb, (accent > 1.5 ? vec3(0.5, 0.36, 0.06) : vec3(0.46, 0.46, 0.44)) * shade, min(accent, 1.0) * 0.85);
        if (plate) {
          alb *= uPaint;
          // 漆：识别带、带两边的白线、舷号。漆是掉了皮的
          float chip = 1.0 - 0.85 * smoothstep(0.44, 0.62, fbm(vec3(uv * 34.0, vSeed * 9.0))), aa = 1.3 * px;
          if (skin) { float band = smoothstep(2.82 - aa, 2.82 + aa, uv.x) * (1.0 - smoothstep(3.08 - aa, 3.08 + aa, uv.x));
            float pin = smoothstep(2.73 - aa, 2.73 + aa, uv.x) * (1.0 - smoothstep(2.765 - aa, 2.765 + aa, uv.x)) + smoothstep(3.135 - aa, 3.135 + aa, uv.x) * (1.0 - smoothstep(3.17 - aa, 3.17 + aa, uv.x));
            alb = mix(alb, uStripe * (0.8 + 0.3 * tone) * shade, band * chip); alb = mix(alb, vec3(0.5, 0.5, 0.48) * shade, pin * chip); }
          float num = 0.0;
          if (abs(nl.x) > 0.9 && abs(abs(p.x) - 1.045) < 0.035) num = number(vec2(((p.x < 0.0 ? p.y : -p.y) + (p.x < 0.0 ? 1.95 : -1.38)) / 0.19, (-p.z - 0.2) / 0.24), vSeed, aa / vec2(0.19, 0.24));   // 两舷燃料段的装甲上
          if (nl.z > 0.8 && abs(p.x) < 0.4 && p.y > 2.0 && p.y < 2.75) num = number(vec2((p.x + 0.33) / 0.22, (p.y - 2.12) / 0.52), vSeed, aa / vec2(0.22, 0.52));                                  // 腹部
          alb = mix(alb, vec3(0.52, 0.52, 0.5) * shade, num * (1.0 - 0.75 * smoothstep(0.54, 0.7, fbm(vec3(uv * 34.0, vSeed * 9.0)))));
        }
        if (part > 9.5 && (skin || abs(nl.z) < 0.5)) { vec2 wg = uv * vec2(62.0, 30.0), wf = fract(wg), wi = floor(wg), wa = fuv * vec2(62.0, 30.0) * 0.7;   // 舷窗：一层甲板一排，一扇窗只有一米宽。窗越小，船越显得大
          float on = step(0.55, hash(vec2(wi.y, vSeed * 7.0))) * step(0.42, hash(wi + vSeed * 3.0)) * step(0.3, hash(vec2(floor(wi.x / 9.0), wi.y + vSeed)));   // 有的甲板黑着，有的舱段黑着
          float w = on * rect(wf, vec2(0.2, 0.42), vec2(0.8, 0.6), wa);
          emi += mix(vec3(1.0, 0.84, 0.6), vec3(0.7, 0.86, 1.0), step(0.86, hash(wi * 1.7 + 0.3))) * 2.2 * (0.5 + hash(wi + 9.1)) * mix(on * 0.11, w, 1.0 - smoothstep(0.3, 1.0, wa.x / 0.7)); }
      } else if (part < 1.5) { alb = vec3(0.045, 0.047, 0.052); rough = 0.8; }                        // 板缝底下的舰体
      else if (part < 3.5) {                                                                          // 燃料罐：外面包着一圈圈错缝的隔热板，深浅不一，有几块是后换的；隔一段一道加强箍；霜痕顺着圆周往下挂
        float R = vTone > 0.45 ? 0.36 : 0.2, nth = vTone > 0.45 ? 28.0 : 16.0, th = atan(nl.z, nl.x) / 6.2832 + 0.5, rr = R * max(length(nl.xz), 0.05);
        vec2 g = vec2(p.y * 9.0, th * nth); g.y += 0.5 * mod(floor(g.x), 2.0); vec2 gf = fract(g), cell = vec2(1.0 / 9.0, 6.2832 * rr / nth);
        float id = hash(vec2(floor(g.x), mod(floor(g.y), nth)) + vSeed * 7.3 + R * 10.0), e = min(min(gf.x, 1.0 - gf.x) * cell.x, min(gf.y, 1.0 - gf.y) * cell.y);
        float lw = 0.0014, w = max(lw, 1.3 * px), lod = smoothstep(2.0, 5.0, cell.y / px), seam = lod * (lw / w) * (1.0 - smoothstep(0.0, w, e));
        float belt = smoothstep(0.42, 0.5, abs(fract(p.y * 2.2) - 0.5)), patchy = fbm(p * vec3(5.0, 2.0, 5.0) + vSeed * 3.0), streak = smoothstep(0.35, 0.7, fbm(vec3(th * 40.0, p.y * 1.3, vSeed * 3.0 + R)));
        alb = vec3(0.128, 0.134, 0.146) * (0.8 + 0.3 * vTone) * (0.72 + 0.56 * patchy) * (1.0 + lod * ((id - 0.5) * 0.22 + (id > 0.94 ? 0.3 : id < 0.07 ? -0.35 : 0.0))) * (1.0 - 0.35 * belt) * (1.0 - 0.75 * seam) * (0.85 + 0.3 * streak);
        float aa = 1.3 * px, warn = smoothstep(-1.585 - aa, -1.585 + aa, p.y) * (1.0 - smoothstep(-1.555 - aa, -1.555 + aa, p.y));                    // 靠前的一头刷着一圈黄漆，掉了不少
        alb = mix(alb, vec3(0.42, 0.3, 0.05) * (0.7 + 0.5 * patchy), warn * (1.0 - 0.8 * smoothstep(0.45, 0.62, fbm(vec3(th * 60.0, p.y * 30.0, vSeed)))));
        rough = clamp(0.5 + 0.25 * (fract(id * 7.7) - 0.5) + 0.2 * patchy, 0.3, 0.85); f0 = 0.07; seamM = seam; pid = id;
        H += -0.0018 * seam + lod * (id - 0.5) * 0.0006 + 0.0012 * belt; }
      else if (part < 4.5) {                                                                          // 散热板：一格格装在框架里；格子里是密密的翅片，隔几米一根暗红的热管
        vec2 g = vec2(abs(p.x) - 0.27, p.y + 3.66) / vec2(0.165, 0.26), gf = fract(g); float e = min(min(gf.x, 1.0 - gf.x) * 0.165, min(gf.y, 1.0 - gf.y) * 0.26), w = max(0.006, 1.3 * px), fr = 1.0 - smoothstep(0.0, w, e - 0.004);
        float near1 = 1.0 - smoothstep(0.3, 1.0, px / 0.0035), fin = abs(fract(p.y / 0.011) - 0.5) * 2.0;
        float pd = (0.5 - abs(fract(p.x * 24.0) - 0.5)) / 24.0, fx = fwidth(p.x), pw = max(0.0036, 0.9 * fx);                               // 热管：比一个像素还细的时候按像素的宽度摊开、调暗，不然斜着看是一片摩尔纹
        float pipe = (1.0 - smoothstep(0.3 * pw, 1.7 * pw, pd)) * (0.0036 / pw) * (1.0 - smoothstep(0.2, 0.45, fx * 24.0)) * (1.0 - fr);
        alb = mix(vec3(0.026, 0.026, 0.032) * (0.75 + 0.5 * hash(floor(g) + 1.7)) * (1.0 - 0.45 * near1 * smoothstep(0.5, 0.9, fin)), vec3(0.1, 0.103, 0.112), fr); f0 = mix(0.25, 0.3, fr); rough = mix(0.34, 0.5, fr);
        H += 0.004 * fr * (1.0 - smoothstep(0.003, 0.008, px)) - 0.0012 * near1 * smoothstep(0.5, 0.9, fin) * (1.0 - fr) + 0.002 * pipe * (1.0 - smoothstep(0.05, 0.16, fx * 24.0)); emi += vec3(1.0, 0.2, 0.035) * (0.07 + 0.9 * vRun) * pipe;
        rimK = mix(0.4 + 0.45 * hash(floor(g) + 1.7), 1.0, fr) * (0.8 + 0.4 * fbm(vec3(p.x * 3.0, p.y * 40.0, vSeed))); }                   // 逆光擦出来的那层亮：框亮、格子暗，一格一格不一样
      else if (part < 5.5) { float ring = smoothstep(0.8, 0.95, abs(fract(p.y * 22.0) - 0.5) * 2.0) * (1.0 - smoothstep(0.3, 1.0, px / 0.003));
        alb = mix(vec3(0.06, 0.056, 0.052), vec3(0.085, 0.066, 0.1), smoothstep(-5.4, -6.2, p.y)) * (0.7 + 0.6 * fbm(p * vec3(14.0, 3.0, 14.0))) * (1.0 - 0.4 * ring); f0 = 0.3; rough = 0.52; H -= 0.001 * ring; }          // 喷口：烧出蓝紫色的金属
      else if (part < 6.5) { float d = clamp((p.y + 6.25) / 0.95, 0.0, 1.0), ring = 0.55 + 0.45 * smoothstep(0.3, 0.5, abs(fract(d * 9.0) - 0.5));       // 喷口内壁：一圈圈的冷却环，越往里越亮；最里面是喉口
        alb = vec3(0.035, 0.034, 0.036); f0 = 0.4; rough = 0.45;
        emi += vec3(0.35, 0.6, 1.0) * ((0.012 + 0.5 * pow(d, 4.0)) * ring * (0.25 + 7.0 * vRun) + step(0.9, vTone) * (0.5 + 12.0 * vRun)); }
      else if (part < 7.5) { bool ax = abs(fract(vTone * 10.0) - 0.5) < 0.2; float along = ax ? p.x : p.y, across = ax ? (abs(nl.y) > abs(nl.z) ? p.z : p.y) : (abs(nl.x) > abs(nl.z) ? p.z : p.x);
        float mull = smoothstep(0.2, 0.3, abs(fract(along / 0.034) - 0.5) * 2.0) * (0.55 + 0.9 * hash(vec2(floor(along / 0.034), vSeed)));   // 成排的窗：一扇一扇隔开，亮度不一
        if (vTone < 0.7) { vec2 pg = vec2(along / 0.0085, across / 0.0125), pf = fract(pg), pi = floor(pg);                                  // 贴近了看，一扇大窗里还分着小格：竖棂、横档，一格一格明暗不一，有的黑着
          float pe = min(min(pf.x, 1.0 - pf.x) * 0.0085, min(pf.y, 1.0 - pf.y) * 0.0125), pw = max(0.0007, 1.3 * px), near1 = 1.0 - smoothstep(0.3, 1.0, px / 0.0028);
          mull *= mix(1.0, smoothstep(0.0, pw, pe - 0.0005) * (0.4 + 1.0 * hash(pi + vSeed * 5.0)) * step(0.14, hash(pi * 1.3 + 7.0 + vSeed)) * (0.75 + 0.5 * pf.y), near1); }
        alb = vec3(0.02); emi += (vTone < 0.3 ? vec3(1.0, 0.82, 0.55) : vTone < 0.7 ? vec3(0.6, 0.82, 1.0) : vec3(1.0, 0.12, 0.05)) * 0.95 * mix(0.6, mull, 1.0 - smoothstep(0.3, 1.0, px / 0.012)); }
      else { alb = vec3(0.1); emi += vec3(1.0, 0.95, 0.85) * 14.0; }                                  // 射灯的灯头
      rimK *= (1.0 - 0.6 * seamM) * (0.75 + 0.5 * pid);
      float hx = dFdx(H), hy = dFdy(H); vec3 r1 = cross(dpy, nl), r2 = cross(nl, dpx); float det = dot(dpx, r1);   // 按高度的变化把法线拧一点
      vec3 gr = abs(det) > 1e-16 ? (hx * r1 + hy * r2) / det : vec3(0.0); gr *= min(1.0, 1.5 / (length(gr) + 1e-6));
      vec3 nb = normalize(nl - gr), ng = turnF(nl, 1.0), n = turnF(nb, 1.0), vl = turnF(v, -1.0);
      float ndl = max(dot(n, uSun), 0.0), ndg = dot(ng, uSun), sh = ndg <= 0.0 ? 0.0 : vSh2 > 0.5 ? shadowAt(uShadow2, uShadowMat2, p, nl, ndg) : mix(shadowAt(uShadow, uShadowMat, p, nl, ndg), 1.0, vTurn);     // 转了向的战舰不查头一张影子图（那是按没转向时拍的）；镜头贴着拍的那一艘查第二张
      float nf = 0.5 + 0.5 * dot(n, FILL), rim = pow(clamp(1.0 - max(dot(n, v), 0.0), 0.0, 1.0), 3.0);
      vec3 sunC = vec3(1.0, 0.95, 0.88) * 2.2;
      vec3 col = (alb * ndl + ggx(n, v, uSun, rough, f0)) * sunC * sh + alb * vec3(0.55, 0.7, 1.0) * (0.028 + 0.18 * nf * nf * nf) * vAO
        + vec3(1.0, 0.95, 0.88) * rim * rimK * pow(max(-dot(v, uSun), 0.0), 2.0) * 0.45 * vAO;                 // 逆光时，几乎侧对镜头的面被太阳擦出一道亮边
      for (int i = 0; i < ${NF}; i++) { vec3 L = uFloodP[i].xyz - p; float d2 = dot(L, L); L *= inversesqrt(d2);                                       // 舰上的射灯：一个个光锥，中间亮、边上暗
        float cone = smoothstep(uFloodD[i].w, mix(uFloodD[i].w, 1.0, 0.65), dot(-L, uFloodD[i].xyz));
        col += (alb * max(dot(nb, L), 0.0) + ggx(nb, vl, L, rough, f0) * 0.6) * uFloodC[i] * cone * uFloodP[i].w * vAO * 1.5 / (0.2 + d2 * 3.0); }
      { vec3 L = vec3(0.0, -6.9, 0.0) - p; float d2 = dot(L, L); col += alb * vec3(0.4, 0.62, 1.0) * (0.08 + 3.0 * vRun) * max(dot(nb, L * inversesqrt(d2)), 0.0) * vAO / (1.0 + d2 * 0.5); }   // 发动机的光
      for (int i = 0; i < 4; i++) { vec3 L = uLp[i].xyz - vW; float d2 = dot(L, L); col += alb * vec3(1.0, 0.72, 0.45) * uLp[i].w * max(dot(n, L * inversesqrt(d2)), 0.0) / (1.0 + d2 * 0.004); }   // 旁边的火球照过来
      col += emi;
      float since = uTime - vTime.x, h = clamp(since / (vTime.y - vTime.x), 0.0, 1.0);                 // 被击穿之后：h 从 0 走到 1 就是聚变爆炸
      if (since > 0.0) {
        vec3 Lw = vec3(clamp(p.x, -0.9, 0.9), -${ZT.toFixed(1)}, 0.0) - p; float d2 = dot(Lw, Lw), dl = length(vec2(p.y + ${ZT.toFixed(1)}, p.z));   // 水滴横穿舰体的那条线上，离这一点最近的地方
        float flick = 0.7 + 0.6 * noise3(vec3(uTime * 21.0, vSeed * 91.0, 3.0)), I = (0.5 * exp(-since * 8.0) + 0.2 * h + 2.6 * h * h * h) * flick;      // 燃料舱里的火光：击穿的一瞬闪一下，然后越烧越亮
        col += alb * vec3(1.0, 0.52, 0.2) * I * 9.0 * max(dot(nb, Lw * inversesqrt(d2 + 1e-6)), 0.0) / (0.06 + d2);                                     // 光是从里面往外照的：朝着伤口的面亮，背着的面不亮
        float sig = 0.09 + 1.5 * h * h, temp = exp(-dl * dl / (2.0 * sig * sig)) * (0.4 + 0.8 * noise3(p * vec3(2.6, 4.0, 4.0) + vSeed * 13.0) + 0.3 * noise3(p * 23.0 + vSeed * 7.0)) * (0.86 + 0.22 * pid) * (0.45 + 0.55 * h + 0.5 * exp(-since * 5.0));
        temp = clamp(temp * (1.0 + 1.2 * seamM), 0.0, 1.0);                                             // 烧红的范围顺着伤口往外漫，一块板一块板深浅不一，板缝里透出来的最亮
        vec3 hot = vec3(0.9, 0.08, 0.01) * smoothstep(0.0, 0.3, temp) * 0.9 + vec3(1.0, 0.45, 0.08) * smoothstep(0.22, 0.62, temp) * 1.6 + vec3(1.0, 0.9, 0.7) * smoothstep(0.6, 1.0, temp) * 5.0;
        col = mix(col, hot, smoothstep(0.0, 0.3, temp));
        float lip = exp(-pow((dl - 0.02) / 0.011, 2.0)) * (0.35 + 0.65 * exp(-since * 1.6) + h);        // 弹孔：直径两三米，边缘是熔化翻卷的一圈，洞里是燃料舱的火光
        col += vec3(1.0, 0.72, 0.4) * lip * 5.0;
        col = mix(col, vec3(1.0, 0.5, 0.18) * (1.6 + 6.0 * I), 1.0 - smoothstep(0.009, 0.014, dl));
      }
      gl_FragColor = vec4(mix(col, vec3(3.4, 1.5, 0.4) * (0.5 + 0.9 * noise3(p * 1.3 + uTime * 0.8)), step(vTime.y, uTime)), 1.0);   // 爆炸后整艘都是熔化的
    }` }));
const fleets = models.flatMap((levels, type) => levels.map((sh, m) => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(sh.pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(sh.nor, 3)); g.setAttribute("aPart", new THREE.BufferAttribute(sh.part, 1));
  g.setAttribute("aTone", new THREE.BufferAttribute(sh.tone, 1)); g.setAttribute("aSurf", new THREE.BufferAttribute(sh.surf, 4)); g.setAttribute("aDim", new THREE.BufferAttribute(sh.dim, 2)); g.setAttribute("aAO", new THREE.BufferAttribute(sh.ao, 1));
  for (const [name, n] of [["aBase", 3], ["aDrift", 4], ["aTime", 2], ["aSeed", 1]]) { const a = new THREE.InstancedBufferAttribute(new Float32Array(CAP[m] * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); }
  g.instanceCount = 0; const mesh = new THREE.Mesh(g, materials[type]); mesh.frustumCulled = false; far.add(mesh); return mesh;
}));
// 每一帧：按每艘战舰在画面上有多大，分到三档里。顺手量一下镜头离最近的舰体有多远：贴得近，近裁剪面就跟着拉近
const CAND = [], LISTS = fleets.map(() => []), AX = V();
const skins = models.map(([, , hero]) => {
  const step = Math.max(1, Math.floor(hero.count / 9000)), out = [];
  for (let i = 0; i < hero.count; i += step) out.push(hero.pos[3*i], hero.pos[3*i+1], hero.pos[3*i+2]);
  return new Float32Array(out);
});   // 舰体表面的抽样点
function pickLOD(t) {
  const px = (2 * Math.tan((camera.fov * Math.PI) / 360)) / H, cp = camera.position; camera.getWorldDirection(BZ); CAND.length = 0; LISTS.forEach((l) => (l.length = 0));
  // 镜面拍六面时需要全阵列，普通镜头只提交视锥内的舰体。
  const allSides = cp.distanceToSquared(dropPos(t, DP)) < 64;
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const bounds = new THREE.Sphere(V(), 7.2);
  let dmin = 1e9;
  for (const s of ships) { if (t > s.boom + 1.5) continue;
    posAt(s, t, bounds.center);
    if (!allSides && !frustum.intersectsSphere(bounds)) continue;
    A.copy(bounds.center).sub(cp); const dist = A.length(), size = SHIP_LEN / (Math.max(dist, 0.01) * px);
    if (dist < 40) {
      if (dist < 12 && (Math.min(t, s.hit) <= s.alarm || Math.min(t, s.hit) >= s.alarm + 2.5)) {                 // 没转向的、转完了的：量到表面（转完了的，先把镜头的位置转回它的舰体坐标）
        if (Math.min(t, s.hit) > s.alarm) { const d = AX.copy(s.drift).normalize(), sn = Math.hypot(d.x, d.z); if (sn > 1e-4) A.applyAxisAngle(B.set(d.z / sn, 0, -d.x / sn), -Math.atan2(sn, d.y)); }
        const SKIN = skins[s.type];
        let d2 = 1e9; for (let i = 0; i < SKIN.length; i += 3) { const dx = SKIN[i] + A.x, dy = SKIN[i + 1] + A.y, dz = SKIN[i + 2] + A.z, d = dx * dx + dy * dy + dz * dz; if (d < d2) d2 = d; } dmin = Math.min(dmin, Math.sqrt(d2) - 0.15); posAt(s, t, A).sub(cp); }
      else { turnAt(s, t, AX.set(0, 1, 0)); dmin = Math.min(dmin, B.copy(A).addScaledVector(AX, Math.max(-6.4, Math.min(6.5, -A.dot(AX)))).length() - 1.9); } }
    if (A.dot(BZ) < -8 || size < 70) LISTS[s.type * 3].push(s); else CAND.push([size, s, dist]); }
  camera.near = Math.max(0.02, Math.min(1, dmin * 0.5)); camera.updateProjectionMatrix();
  const heroMax = 600 * camera.near;                                                                  // 近裁剪面拉近以后，远处分不清一层层贴得很近的面：特写档只留给近处的
  CAND.sort((a, b) => b[0] - a[0]);
  CAND.forEach(([size, s, dist], i) => LISTS[s.type * 3 + (i < CAP[2] && size > 380 && dist < heroMax ? 2 : i < CAP[1] ? 1 : 0)].push(s));
  UF.uCam.value.copy(cp);
  fleets.forEach((mesh, m) => { const g = mesh.geometry, at = g.attributes, list = LISTS[m];
    list.forEach((s, k) => { at.aBase.setXYZ(k, s.base.x - cp.x, s.base.y - cp.y, s.base.z - cp.z); at.aDrift.setXYZW(k, s.drift.x, s.drift.y, s.drift.z, s.alarm); at.aTime.setXY(k, s.hit, s.boom); at.aSeed.setX(k, s.seed); });
    at.aBase.needsUpdate = at.aDrift.needsUpdate = at.aTime.needsUpdate = at.aSeed.needsUpdate = true; g.instanceCount = list.length; mesh.visible = list.length > 0; });
}

// 发动机尾焰：一团有体积的发光气体，不是一层壳——每个像素顺着视线穿过尾焰走 24 步，把一路上的光加起来。顺着喷流看过去，光是一整条加起来的，比从侧面看亮得多。
// 一个主喷口的粗喷流，四个副喷口的细喷流：喷口外一小段白热、有一节一节的激波，往后变蓝、变宽、变淡。平时发动机多半关着，只有一点余光；拉响警报后全开；加速度越大的战舰喷得越长
const PL_R = 1.9, PL_Y = -5.9;                                                                          // 包住尾焰的圆筒：半径，和它靠舰尾的那一头在哪
const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 20, 1, false).translate(0, 0.5, 0), plumeGeo = new THREE.InstancedBufferGeometry();
plumeGeo.index = cylGeo.index; plumeGeo.setAttribute("position", cylGeo.attributes.position); plumeGeo.instanceCount = N; perShip(plumeGeo, ships);
const plume = new THREE.Mesh(plumeGeo, new THREE.ShaderMaterial({ uniforms: U, side: THREE.FrontSide, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  vertexShader: `attribute vec3 aBase; attribute vec4 aDrift; attribute vec2 aTime; uniform float uTime; varying vec3 vL; flat varying vec3 vCamL; flat varying vec4 vP; ${DRIFT}
    vec3 unturn(vec3 v, vec4 drift, float hit) { vec3 d = normalize(drift.xyz); float s = length(d.xz); if (s < 0.0001) return v;                // turn 反过来：世界坐标里的一个向量，在舰体坐标里朝哪
      vec3 k = vec3(d.z, 0.0, -d.x) / s; float a = atan(s, d.y) * smoothstep(0.0, 2.5, min(uTime, hit) - drift.w), c = cos(a);
      return v * c - cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - c); }
    void main() { float run = smoothstep(0.0, 1.5, uTime - aDrift.w), pw = clamp(length(aDrift.xyz) / 2.5, 0.3, 2.2), len = 0.6 + 13.0 * run * (0.8 + 0.25 * pw);
      vP = vec4(run, len, pw, fract(sin(dot(aBase.xy, vec2(12.9898, 78.233))) * 43758.5453));
      vL = vec3(-position.x * ${PL_R.toFixed(1)}, ${PL_Y.toFixed(1)} - position.y * (len + 0.35), position.z * ${PL_R.toFixed(1)});
      vec3 sp = shipAt(aBase, aDrift, aTime.x); vCamL = unturn(cameraPosition - sp, aDrift, aTime.x);
      gl_Position = projectionMatrix * viewMatrix * vec4(sp + turn(vL, aDrift, aTime.x) * step(uTime, aTime.x), 1.0); }`,                        // 被击穿的一刻发动机就灭了
  fragmentShader: `varying vec3 vL; flat varying vec3 vCamL; flat varying vec4 vP; uniform float uTime; ${GLSL}
    void main() { float run = vP.x, len = vP.y, yb = ${PL_Y.toFixed(1)} - len - 0.35; vec3 o = vL, d = normalize(vL - vCamL);
      float a = dot(d.xz, d.xz), b = dot(o.xz, d.xz), c = dot(o.xz, o.xz) - ${(PL_R * PL_R).toFixed(2)}, t1 = 100.0;                              // 从圆筒表面这一点顺着视线往里走，到从另一边出去有多远
      if (a > 1.0e-9) t1 = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
      if (abs(d.y) > 1.0e-7) t1 = min(t1, max((${PL_Y.toFixed(1)} - o.y) / d.y, (yb - o.y) / d.y));
      if (t1 <= 0.0) discard;
      float dt = t1 / 24.0, j = hash(gl_FragCoord.xy * 0.71 + fract(uTime * 13.7) * 91.0), T = 1.0, amp = (0.1 + 0.9 * run) * (0.85 + 0.15 * vP.z); vec3 sum = vec3(0.0);
      for (int i = 0; i < 24; i++) { vec3 q = o + d * ((float(i) + j) * dt); float e = 0.0, s = -6.25 - q.y, s2 = -5.92 - q.y;                   // s：离主喷口多远；s2：离副喷口多远
        float flow = 0.7 + 0.6 * noise3(vec3(q.x * 1.8, (s - uTime * 30.0) * 0.55 + vP.w * 17.0, q.z * 1.8));                                    // 气流里的明暗，顺着喷流往后跑
        if (s > 0.0) { float u = s / len, w = 0.4 * (1.0 + 0.9 * u), k = 0.4 / w;
          e += k * k * (pow(max(1.0 - u, 0.0), 1.6) + 2.5 * exp(-s / 1.1) * run) * (1.0 + 0.45 * cos(7.39 * s) * exp(-s / 2.5) * run) * exp(-dot(q.xz, q.xz) / (w * w)); }
        if (s2 > 0.0) { float l2 = 0.5 * len + 0.2, u = s2 / l2, w = 0.2 * (1.0 + 0.9 * u), k = 0.2 / w; vec2 r = abs(q.xz) - vec2(0.66, 0.46);
          e += 0.55 * k * k * (pow(max(1.0 - u, 0.0), 1.6) + 2.5 * exp(-s2 / 0.7) * run) * (1.0 + 0.45 * cos(12.0 * s2) * exp(-s2 / 1.5) * run) * exp(-dot(r, r) / (w * w)); }
        e *= 1.6 * amp * flow;
        sum += mix(vec3(0.2, 0.45, 1.0), vec3(0.8, 0.9, 1.0), clamp(e / 2.0, 0.0, 1.0)) * e * T * dt; T *= exp(-0.14 * e * dt); }                // 气体自己也挡光：顺着喷流看，亮到一定程度就不再往上加
      gl_FragColor = vec4(sum, 1.0); }` }));
plume.frustumCulled = false; far.add(plume);

// 每艘战舰身上的五盏灯：舰首、舰桥、两块散热板的外缘、舰尾的发动机光。离得再远也至少有一个像素，远看阵列才是一片灯
const quad = new THREE.PlaneGeometry(2, 2);
function billboards(count, attrs, vertexBody, fragmentBody) {
  const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute("position", quad.attributes.position); g.instanceCount = count;
  for (const [name, arr, n] of attrs) g.setAttribute(name, inst(arr, n));
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: U, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, vertexShader: vertexBody, fragmentShader: fragmentBody }));
  m.frustumCulled = false; return m;
}
// 每盏灯：位置 3、颜色 3、(世界半径, 最小像素半径, 警报后变亮多少)
const LAMPS = models.map(([, , hero]) => hero.lamps.map(l => [...l.p.toArray(), ...l.c, l.r, l.px, l.run]));
const lamps = ships.flatMap((s) => LAMPS[s.type].map((l) => ({ s, l })));
far.add(billboards(lamps.length, [["aBase", lamps.flatMap((x) => x.s.base.toArray()), 3], ["aDrift", lamps.flatMap((x) => [...x.s.drift.toArray(), x.s.alarm]), 4],
  ["aTime", lamps.flatMap((x) => [x.s.hit, x.s.boom]), 2], ["aOff", lamps.flatMap((x) => x.l.slice(0, 3)), 3], ["aCol", lamps.flatMap((x) => x.l.slice(3, 6)), 3], ["aSz", lamps.flatMap((x) => x.l.slice(6, 9)), 3]],
  `attribute vec3 aBase, aOff, aCol, aSz; attribute vec4 aDrift; attribute vec2 aTime; uniform float uTime, uPx, uLamp; varying vec2 vUv; varying vec3 vCol; ${DRIFT}
   void main() { vUv = position.xy; float run = smoothstep(0.0, 1.5, uTime - aDrift.w) * aSz.z * step(uTime, aTime.x); vCol = aCol * (2.4 * (1.0 - 0.75 * aSz.z) + 5.0 * run) * uLamp;
     vec4 mv = viewMatrix * vec4(shipAt(aBase, aDrift, aTime.x) + turn(aOff, aDrift, aTime.x), 1.0);
     float pxr = -mv.z * uPx; if (aSz.y <= 0.0) vCol *= clamp(aSz.x / pxr - 0.35, 0.0, 1.0);          // 没有最小尺寸的灯（航行灯）：小到不足一个像素就淡出
     mv.xy += position.xy * max(aSz.x * (1.0 + 0.8 * run), max(aSz.y, 0.6) * pxr) * step(uTime, aTime.y); gl_Position = projectionMatrix * mv; }`,
  `varying vec2 vUv; varying vec3 vCol; void main() { float r = length(vUv); gl_FragColor = vec4(vCol * exp(-r * r * 5.0) * smoothstep(1.0, 0.8, r), 1.0); }`));

// 火：每艘五张朝向镜头的贴片——0 击穿瞬间的蓝白火花、1 聚变的一闪、2 吞没全舰又缩回去的火球、3 一道横向的光芒、4 熔液炸开后很久不散的暗红光
// 每张：位置 3、(开始时间, 持续多久)、(半径, 种类, 随机数)
const fires = order.flatMap((s) => [[...s.P.toArray(), s.hit, 0.35, 2.6, 0, s.seed], [...s.B.toArray(), s.boom, 0.28, 15, 1, s.seed], [...s.B.toArray(), s.boom, 2.3 + 0.6 * s.seed, 20 + 16 * s.seed, 2, s.seed],
  [...s.B.toArray(), s.boom, 0.45, 64, 3, s.seed], [...s.B.toArray(), s.boom + 1.5, 30, 15 + 6 * s.seed, 4, s.seed], [...s.P.toArray(), s.hit, s.boom - s.hit, 3.4, 5, s.seed]]);
far.add(billboards(fires.length, [["aCenter", fires.flatMap((f) => f.slice(0, 3)), 3], ["aT", fires.flatMap((f) => f.slice(3, 5)), 2], ["aK", fires.flatMap((f) => f.slice(5, 8)), 3]],
  `attribute vec3 aCenter, aK; attribute vec2 aT; uniform float uTime, uPx; varying vec2 vUv; varying float vAge, vKind, vSeed, vTiny, vNear;
   void main() { vUv = position.xy; vKind = aK.y; vSeed = aK.z; vAge = (uTime - aT.x) / aT.y; float on = step(0.0, vAge) * step(vAge, 1.0), a = clamp(vAge, 0.0, 1.0), rad;
     if (vKind < 0.5) rad = 0.4 + 0.6 * a; else if (vKind < 1.5) rad = 0.5 + 0.5 * a;
     else if (vKind < 2.5) rad = a < 0.25 ? 0.25 + 0.75 * (1.0 - pow(max(1.0 - a / 0.25, 0.0), 3.0)) : 1.0 - 0.35 * pow(max((a - 0.25) / 0.75, 0.0), 1.4);
     else if (vKind < 3.5) rad = 1.0; else if (vKind < 4.5) rad = 0.3 + 0.7 * pow(a, 0.35); else rad = 0.3 + 0.7 * a;
     vec4 mv = viewMatrix * vec4(aCenter, 1.0); float px = max(-mv.z, 0.001) * uPx, minR = (vKind > 3.5 && vKind < 4.5 ? 1.4 : 0.0) * px;
     vTiny = smoothstep(0.5, 1.0, minR / (rad * aK.x)); vNear = smoothstep(40.0, 200.0, rad * aK.x / px);       // 余烬离得再远也留一个暗红的点；离得很近时让位给一滴滴的熔液
     vec2 sz = vec2(max(rad * aK.x, minR)); if (vKind > 2.5 && vKind < 3.5) sz.y *= 0.035;
     mv.xy += position.xy * sz * on; gl_Position = projectionMatrix * mv; }`,
  `varying vec2 vUv; varying float vAge, vKind, vSeed, vTiny, vNear; uniform float uFire; ${GLSL}
   void main() { float r = length(vUv), life = clamp(1.0 - vAge, 0.0, 1.0); vec3 col;
     if (vKind > 2.5 && vKind < 3.5) { gl_FragColor = vec4(vec3(0.6, 0.78, 1.0) * exp(-vUv.x * vUv.x * 10.0) * exp(-vUv.y * vUv.y * 4.0) * (1.0 - vUv.y * vUv.y) * life * life * 0.9 * uFire, 1.0); return; }
     if (r > 1.0) discard;
     if (vKind < 0.5) col = vec3(0.55, 0.75, 1.0) * exp(-r * r * 9.0) * life * life * 10.0;
     else if (vKind < 1.5) col = vec3(1.0, 0.94, 0.85) * (exp(-r * r * 20.0) * 9.0 + exp(-r * r * 4.5) * 0.51) * life * life;
     else if (vKind < 2.5) {
       // 表面被不均匀的抛射物撕开。扰动锁在膨胀坐标上，外缘先变红，亮核最后收缩。
       vec2 dir = vUv / max(r, 0.0001);
       float seed = vSeed * 91.7;
       float flare = noise3(vec3(dir * 3.7, seed + vAge * 0.8));
       float rays = noise3(vec3(dir * 18.0, seed + r * 0.8 - vAge));
       vec3 p = vec3(vUv * (4.0 + vAge), seed - vAge * 1.25);
       vec2 warp = vec2(fbm(p), fbm(p + 31.5)) - 0.5;
       p.xy += warp * 1.45;
       float knots = fbm(p * 2.3 + vAge);
       float g = knots * 0.65 + fbm(p * 5.5 - vec3(dir, 0.0) * vAge) * 0.35;
       float radius = r / (0.53 + 0.33 * flare + 0.18 * rays * rays);
       float edge = radius + (0.51 - g) * 1.18 + 0.29 * vAge;
       float core = exp(-radius * radius * 14.0) * life;
       float heat = clamp((0.99 - edge + (g - 0.44) * 1.34) * (1.03 - vAge) + core, 0.0, 1.0);
       float dust = 1.0 - smoothstep(0.47, 0.94, edge);
       float arc = exp(-abs(edge - 0.66) * 24.0) * smoothstep(0.43, 0.68, g);
       float jet = pow(max(0.0, rays), 8.0) * exp(-r * 3.5) * (1.0 - smoothstep(0.55, 0.94, r));
       vec3 mantle = mix(vec3(0.55, 0.043, 0.006), vec3(2.0, 0.59, 0.085), smoothstep(0.09, 0.56, heat));
       mantle = mix(mantle, vec3(4.3, 2.68, 1.28), smoothstep(0.52, 1.0, heat));
       col = (mantle * dust * (0.18 + heat * heat) + vec3(0.98, 0.29, 0.054) * (arc + 2.4 * jet)
         + vec3(3.7, 4.1, 4.8) * core * core) * life * (0.78 + 0.66 * vSeed);
     }

     else if (vKind > 4.5) { float n = fbm(vec3(vUv * 1.8, vSeed * 23.0 + vAge * 2.5)); col = vec3(1.0, 0.42, 0.12) * exp(-r * r * 4.5) * (0.3 + 1.2 * n) * (0.1 + 0.9 * vAge * vAge) * 0.8; }   // 伤口往外喷的气，被里面的火照亮
     else { float n = fbm(vec3(vUv * 2.2, vSeed * 19.0 + vAge * 1.5)), m = smoothstep(0.3, 0.75, n), shape = mix(smoothstep(0.2, 0.75, n + 0.6 - r), 1.0, vTiny);
       col = mix(vec3(0.3, 0.02, 0.0), vec3(1.1, 0.3, 0.05), m * m) * exp(-r * r * 2.4) * shape * smoothstep(0.0, 0.01, vAge) * pow(life, 1.2) * (0.22 + 1.0 * vTiny) * (1.0 - 0.85 * vNear); }
     gl_FragColor = vec4(col * smoothstep(1.0, 0.85, r) * uFire, 1.0); }`));

// 熔液：每艘 96 滴。火球熄灭后熔化的舰体炸开，暗红色的金属熔液往四面八方飞
const DEB = 96, dc = [], dv = [], dt = [];
order.forEach((s) => { for (let i = 0; i < DEB; i++) { const d = V(gauss(), gauss(), gauss()).normalize().multiplyScalar(2 + 24 * rnd() * rnd()); dc.push(...s.B.toArray()); dv.push(...d.toArray()); dt.push(s.boom + 1.5, rnd()); } });
// 飞溅的小东西（熔液、火星）不画成圆点，画成一条拖尾：这一帧快门开着的 1/60 秒里它在画面上从哪走到哪，就画多长（镜头自己在动也算进去），亮度按拉长的比例摊薄。
// 一帧里的几次采样画的都是这同一条。要是每次采样各画各的圆点或短线，贴近了看，飞得快的会被拆成一串点、一串珠子
// size：它本身多大（世界单位）；maxPx：最粗画几个像素；maxE：贴近了看本该更粗的，不画粗，折成更亮（最多按几个像素算）
const STREAK = (at, size, maxPx, maxE) => `uniform float uTime, uPx, uT0, uT1, uVPon; uniform mat4 uVP0, uVP1; uniform vec2 uHalf; varying vec2 vUv; varying vec4 vK; vec3 at(float t) { ${at} }
    void streak() { mat4 own = projectionMatrix * viewMatrix; vec4 c0 = (uVPon > 0.5 ? uVP0 : own) * vec4(at(uT0), 1.0), c1 = (uVPon > 0.5 ? uVP1 : own) * vec4(at(uT1), 1.0);
      vec4 cm = own * vec4(at(0.5 * (uT0 + uT1)), 1.0);                                                    // 远近（被谁挡住）按当前这一次采样的镜头算：近裁面每次采样都在调，和 uVP0、uVP1 里的不一样
      if (uT1 <= aT0.x || c0.w < 0.01 || c1.w < 0.01 || cm.w < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec2 n0 = c0.xy / c0.w, n1 = c1.xy / c1.w, d = (n1 - n0) * uHalf; float len = length(d), px = (${size}) / (0.5 * (c0.w + c1.w) * uPx), r = 0.5 * clamp(px, 1.0, ${maxPx}); vec2 ax = len > 0.001 ? d / len : vec2(1.0, 0.0);
      float re = max(r, 1.0); vUv = vec2(position.x * (0.5 * len + re), position.y * re);
      vK = vec4(0.5 * len, r, clamp((uT1 - aT0.x) / max(uT1 - uT0, 0.00001), 0.0, 1.0) * clamp(px, 1.0, ${maxE}) / (2.0 * r), smoothstep(0.75, 1.5, r));
      gl_Position = vec4(0.5 * (n0 + n1) + (ax * vUv.x + vec2(-ax.y, ax.x) * vUv.y) / uHalf, cm.z / cm.w, 1.0); }`;
// 画法分两种。够大的（半径 1.5 像素以上）：一条两头圆的线，中间亮、边上暗，亮度按拉长的比例摊薄。
// 很小的（远处的余烬只有一个像素）：改成一个两像素宽的"帐篷"，总亮度不变——一个像素的点落在像素正中是亮的、落在缝里就没了，镜头一动整片余烬都在闪；帐篷不管落在哪，加起来一样亮
const DOTFN = `float dotf() { float h = vK.x, r = vK.y;
    float cap = smoothstep(1.0, 0.3, length(vec2(max(abs(vUv.x) - h, 0.0), vUv.y)) / r) * r / (r + h);
    float tent = max(1.0 - abs(vUv.y), 0.0) * clamp(h + 1.0 - abs(vUv.x), 0.0, 1.0) * (1.404 * r * r + 2.6 * h * r) * r / ((r + h) * (2.0 * h + 1.0));
    return mix(tent, cap, vK.w) * vK.z; }`;
far.add(billboards(dc.length / 3, [["aC", dc, 3], ["aVel", dv, 3], ["aT0", dt, 2]],
  `attribute vec3 aC, aVel; attribute vec2 aT0; varying float vAge, vR; ${STREAK("return aC + aVel * max(t - aT0.x, 0.0);", "0.1 + 0.3 * aT0.y", "22.0", "22.0")}
   void main() { vAge = max(0.5 * (uT0 + uT1) - aT0.x, 0.0); vR = aT0.y; streak(); }`,
  `varying vec2 vUv; varying vec4 vK; varying float vAge, vR; uniform float uFire; ${DOTFN} void main() {
     gl_FragColor = vec4(mix(vec3(2.6, 1.0, 0.26), vec3(0.7, 0.08, 0.015), smoothstep(0.0, 2.0 + 4.0 * vR, vAge)) * (0.3 + 0.7 * exp(-vAge * 0.12)) * dotf() * uFire, 1.0); }`));
// 击穿的一瞬：出口一侧喷出一锥白热的碎屑，入口一侧溅起一小片。飞得很快，不到一秒就暗了。
// 镜头贴着拍的那三艘（CLOSE）再加 420 颗细碎的：更小、更慢、散得更开，贴近了看才是一蓬，不是稀稀拉拉几条线
const CLOSE = [0, 22, 1140];                                                                            // 按被击穿的顺序数：第一艘、舷号特写的那艘、贴着拍的逃跑的那艘
{ let sd = 90211; const R = () => { sd = (sd + 0x6d2b79f5) | 0; let x = Math.imul(sd ^ (sd >>> 15), 1 | sd); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const G = () => Math.sqrt(-2 * Math.log(R() + 1e-9)) * Math.cos(6.2832 * R()), SPK = 30, c = [], vel = [], tt = [];
  order.forEach((s, k) => { const dir = (k > 0 ? s.P.clone().sub(order[k - 1].P) : AIM.clone()).normalize();
    for (let i = 0; i < SPK; i++) { const back = i % 5 === 0, d = V(G(), G(), G()).multiplyScalar(back ? 0.6 : 0.2).addScaledVector(dir, back ? -1 : 1).normalize().multiplyScalar((back ? 4 : 8) + 42 * R() * R());
      c.push(...s.P.clone().addScaledVector(dir, back ? -0.9 : 0.9).toArray()); vel.push(...d.toArray()); tt.push(s.hit, R()); }      // 从舰体表面喷出来：入口一侧、出口一侧各一处
    if (CLOSE.includes(k)) for (let i = 0; i < 420; i++) { const back = i % 4 === 0, d = V(G(), G(), G()).multiplyScalar(back ? 0.7 : 0.34).addScaledVector(dir, back ? -1 : 1).normalize().multiplyScalar((back ? 1.5 : 2.5) + 30 * R() * R() * R());
      c.push(...s.P.clone().addScaledVector(dir, back ? -0.9 : 0.9).toArray()); vel.push(...d.toArray()); tt.push(s.hit, 1 + R()); } });                          // 第二个数 ≥ 1 的是细碎的
  far.add(billboards(c.length / 3, [["aC", c, 3], ["aVel", vel, 3], ["aT0", tt, 2]],
    `attribute vec3 aC, aVel; attribute vec2 aT0; varying float vLife, vFine; ${STREAK("float age = max(t - aT0.x, 0.0); return aC + aVel * age * (1.0 - 0.25 * min(age, 1.0));", "(0.03 + 0.05 * fract(aT0.y)) * (aT0.y < 1.0 ? 1.0 : 0.22)", "3.0", "12.0")}
     void main() { vLife = min(1.0 - (0.5 * (uT0 + uT1) - aT0.x) / (0.3 + 0.9 * fract(aT0.y)), 1.0); vFine = step(1.0, aT0.y) * (0.35 + 0.5 * fract(aT0.y * 7.0)); streak(); }`,
    `varying vec2 vUv; varying vec4 vK; varying float vLife, vFine; uniform float uFire; ${DOTFN} void main() { if (vLife <= 0.0) discard;
       gl_FragColor = vec4(mix(vec3(1.0, 0.3, 0.05), vec3(1.0, 0.9, 0.75) * 3.0, vLife * vLife * (1.0 - vFine)) * vLife * dotf() * 2.2 * uFire, 1.0); }`)); }

// 抛射方向在世界空间固定。用同一组速度给炽热气柱和翻滚的金属块定轨道。
const wreckage = new THREE.Group();
far.add(wreckage);
{
  const centers = [], velocities = [], times = [];
  for (const ship of order) {
    const count = ship.k < 100 || CLOSE.includes(ship.k) ? 42 : 12;
    for (let i = 0; i < count; i++) {
      const dir = V(gauss(), gauss(), gauss()).normalize();
      const speed = 9 + 32 * rnd() ** 2;
      centers.push(...ship.B.toArray());
      velocities.push(...dir.multiplyScalar(speed).toArray());
      times.push(ship.boom + 0.04 + 0.23 * rnd(), rnd());
    }
  }
  const attrs = [["aOrigin", centers, 3], ["aVelocity", velocities, 3], ["aBirth", times, 2]];
  const count = times.length / 2;
  const eruption = billboards(count, attrs,
    `attribute vec3 aOrigin, aVelocity;
     attribute vec2 aBirth;
     uniform float uTime, uPx;
     varying vec2 vUv;
     varying float vAge, vSeed, vEnergy;
     void main() {
       vAge = (uTime - aBirth.x) / (1.4 + aBirth.y);
       if (vAge < 0.0 || vAge > 1.0) { gl_Position = vec4(2.0); return; }
       vSeed = aBirth.y;
       float t = uTime - aBirth.x;
       vec3 head = aOrigin + aVelocity * t / (1.0 + 0.74 * t);
       vec3 ray = mat3(viewMatrix) * aVelocity;
       vec2 tangent = ray.xy / max(length(ray.xy), 0.001);
       vec4 mv = viewMatrix * vec4(head, 1.0);
       float width = (0.28 + 1.3 * vSeed) * (0.32 + 1.1 * t);
       float px = max(-mv.z * uPx, 0.0001);
       vEnergy = min(1.0, width / px);
       vUv = position.xy;
       mv.xy += vec2(-tangent.y, tangent.x) * position.y * max(width, px);
       mv.xyz += ray * (position.x - 0.83) * t * 0.18 / (1.0 + t * 0.4);
       gl_Position = projectionMatrix * mv;
     }`,
    `varying vec2 vUv;
     varying float vAge, vSeed, vEnergy;
     uniform float uFire;
     ${GLSL}
     void main() {
       float n = noise3(vec3(vUv.x * 8.0 - 2.0 * vAge, vUv.y, vSeed * 48.0));
       float y = vUv.y + (n - 0.5) * 0.39 * (1.0 - vUv.x);
       float tail = (1.0 - smoothstep(0.84, 1.0, vUv.x)) * smoothstep(-1.0, 0.87, vUv.x);
       float hot = tail * exp(-y * y * (6.0 + 15.0 * tail)) * (0.045 + n * n * n);
       vec3 temp = mix(vec3(3.2, 1.83, 0.82), vec3(0.56, 0.044, 0.003), smoothstep(0.04, 0.66, vAge));
       gl_FragColor = vec4(temp * hot * vEnergy * uFire * (1.0 - vAge), 1.0);
     }`);
  wreckage.add(eruption);

  const plate = new THREE.BoxGeometry(1, 1, 1);
  const chunks = new THREE.InstancedBufferGeometry();
  chunks.index = plate.index;
  chunks.setAttribute("position", plate.attributes.position);
  chunks.setAttribute("normal", plate.attributes.normal);
  for (const [key] of attrs) chunks.setAttribute(key, eruption.geometry.attributes[key]);
  chunks.instanceCount = count;
  const metal = new THREE.Mesh(chunks, new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `attribute vec3 aOrigin, aVelocity;
      attribute vec2 aBirth;
      uniform float uTime;
      varying vec3 vNormal, vDir, vLocal;
      varying float vAge, vSeed;
      vec3 spin(vec3 p, vec3 axis, float a) {
        return p * cos(a) + cross(axis, p) * sin(a) + axis * dot(axis, p) * (1.0 - cos(a));
      }
      void main() {
        vAge = uTime - aBirth.x;
        if (vAge < 0.0 || vAge > 6.0) { gl_Position = vec4(2.0); return; }
        vSeed = aBirth.y;
        vDir = normalize(aVelocity);
        vec3 axis = normalize(vDir.yzx + vec3(0.13, -0.58, 0.22));
        float angle = 57.0 * vSeed + (1.5 + 7.0 * vSeed) * vAge;
        vec3 shape = vec3(0.4 + vSeed, 0.055, 0.22 + fract(vSeed * 31.0) * 0.55);
        vec3 local = position * shape * (0.12 + 0.64 * pow(vSeed, 4.0));
        vNormal = spin(normal, axis, angle);
        vLocal = position;
        vec3 p = aOrigin + aVelocity * vAge * 0.76 + spin(local, axis, angle);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform vec3 uSun;
      varying vec3 vNormal, vDir, vLocal;
      varying float vAge, vSeed;
      void main() {
        float heat = max(dot(-vDir, vNormal), 0.0) + 0.11;
        float edge = smoothstep(0.39, 0.49, max(abs(vLocal.x), abs(vLocal.z)));
        vec3 c = vec3(0.16, 0.18, 0.21) * (0.035 + max(dot(vNormal, uSun), 0.0));
        c += vec3(1.7, 0.33, 0.054) * (heat + edge) * exp(-vAge * (0.98 + vSeed));
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  metal.frustumCulled = false;
  wreckage.add(metal);
}


// ── 水滴：远看是一个蓝白的光点拖着尾迹；近看是一枚真正的镜面水滴，映着四周的一切 ──
const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture([[0, 1], [0.1, 0.85], [0.28, 0.2], [0.6, 0.04], [1, 0]]), blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: false })); far.add(dot);
const TR = 48, trPos = new Float32Array((TR + 1) * 6), trCol = new Float32Array((TR + 1) * 6), trIdx = [];
for (let i = 0; i < TR; i++) trIdx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute("position", new THREE.BufferAttribute(trPos, 3)); trailGeo.setAttribute("color", new THREE.BufferAttribute(trCol, 3)); trailGeo.setIndex(trIdx);
const trail = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide })); trail.frustumCulled = false; far.add(trail);

const cubeRT = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cubeCam = new THREE.CubeCamera(1, 60000, cubeRT);
const HALF = 0.0175, RMAX = 0.386 * HALF, profile = [];                                              // 水滴长 3.5 米 = 0.035 个单位；RMAX 是最粗处的半径
for (let i = 0; i <= 96; i++) { const th = (Math.PI * i) / 96; profile.push(new THREE.Vector2(0.55 * HALF * Math.sin(th) * Math.pow(Math.sin(th / 2), 1.5), -HALF * Math.cos(th))); } // 尾尖头圆
// 镜面除了映出四周，还映出它自己尾部的光环：反射光线打到光环所在的平面上，看落点离那一圈光有多远
const drop = new THREE.Mesh(new THREE.LatheGeometry(profile, 128), new THREE.ShaderMaterial({ uniforms: { uEnv: { value: cubeRT.texture }, uHaloP: { value: V() }, uHaloN: { value: V(0, 0, 1) }, uHaloC: { value: new THREE.Color(0, 0, 0) }, uHaloR: { value: 1 }, uHaloW: { value: 1 } },
  vertexShader: `varying vec3 vW, vNw; void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vNw = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * wp; }`,
  fragmentShader: `varying vec3 vW, vNw; uniform samplerCube uEnv; uniform vec3 uHaloP, uHaloN, uHaloC; uniform float uHaloR, uHaloW;
    void main() { vec3 v = normalize(vW - cameraPosition), n = normalize(vNw), r = reflect(v, n); float f = pow(clamp(1.0 - max(dot(-v, n), 0.0), 0.0, 1.0), 4.0);
      vec3 col = (textureCube(uEnv, r).rgb + textureLod(uEnv, r, 5.0).rgb * 0.7) * vec3(0.95, 0.98, 1.0) + vec3(0.085, 0.16, 0.28) * f;
      // 冷色轮廓仅在掠射角显现，银面映出太阳旁的细高光。
      float solar = max(0.0, dot(r, normalize(vec3(-0.86, 0.1, 0.5))));
      col += vec3(1.0, 0.87, 0.64) * (0.24 * pow(solar, 120.0) + 3.0 * pow(solar, 2700.0));
      float dn = dot(r, uHaloN), th = dot(uHaloP - vW, uHaloN) / (abs(dn) < 0.001 ? 0.001 : dn);
      if (th > 0.0) { float x = (length(vW + r * min(th, 50.0) - uHaloP) - uHaloR) / uHaloR; col += uHaloC * (exp(-300.0 * x * x / uHaloW) * 5.0 / sqrt(uHaloW) + exp(-abs(x) * 6.6) * 0.8); }
      gl_FragColor = vec4(col, 1.0); }` }));
near.add(drop);
// 推进光环：尾尖上一个很亮的蓝色小环，迅速扩大，由蓝变黄变红、变暗消失，下一个接着出现，每秒两三次
// 画成一张垂直于水滴轴线的贴片：一圈白热的细芯，外面裹着有颜色的光晕，亮到能溢出泛光——是光，不是一根铁丝。uW：环越扩越散，变红的时候已经是一圈很宽很淡的光
const halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { uCol: { value: new THREE.Color() }, uHot: { value: 0 }, uW: { value: 1 } }, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
  vertexShader: `varying vec2 vUv; void main() { vUv = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `varying vec2 vUv; uniform vec3 uCol; uniform float uHot, uW;
    void main() { float r = length(vUv), d = r - 0.6, core = exp(-d * d / (0.0012 * uW));
      gl_FragColor = vec4((uCol * (core * 5.0 / sqrt(uW) + exp(-abs(d) * 11.0) * 0.8 + exp(-r * r * 6.0) * 0.25) + vec3(1.0, 0.97, 0.94) * core * core * uHot) * smoothstep(1.0, 0.8, r), 1.0); }` })); near.add(halo);
const haloGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot.material.map, blending: THREE.AdditiveBlending, depthWrite: false })); near.add(haloGlow);
const beam = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunStreak.material.map, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: false })); far.add(beam);   // 激光被镜面反射时的一道横向强光
const HC = new THREE.Color(), HB = new THREE.Color(0.12, 0.42, 2.6), HY = new THREE.Color(1.7, 1.25, 0.22), HR = new THREE.Color(1.1, 0.1, 0.02);
const UP = V(0, 1, 0), FWD = V(0, 0, 1), DP = V(), DD = V();

// ── 后期：两层画完叠在一起，压一下过亮的地方，再加泛光 ──
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(far, camera));
// 景深：镜头贴着水滴对焦时，远处的舰队和星空是虚的——远景画完先横着、竖着各糊一遍，再把近景的水滴叠上去
const blurPass = (dx, dy) => new ShaderPass({ uniforms: { tDiffuse: { value: null }, uR: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uR; varying vec2 vUv;
    void main() { vec3 s = vec3(0.0); float w = 0.0;
      for (int i = -16; i <= 16; i++) { float x = float(i) / 16.0, k = exp(-x * x * 4.6); vec3 c = texture2D(tDiffuse, vUv + vec2(${dx}, ${dy}) * x * uR * 1.36).rgb; float m = c.r + c.g + c.b;   // 核的两头要收到接近 0，不然每个亮点外面都有一圈方边
        if (isnan(m) || isinf(m) || m < 0.0) c = vec3(0.0); s += min(c, vec3(30.0)) * k; w += k; }
      gl_FragColor = vec4(s / w, 1.0); }` });
const blurH = blurPass((1 / W).toFixed(8), "0.0"), blurV = blurPass("0.0", (1 / H).toFixed(8)); composer.addPass(blurH); composer.addPass(blurV);
const nearPass = new RenderPass(near, nearCam); nearPass.clear = false; nearPass.clearDepth = true; composer.addPass(nearPass);
// 很多火球叠在一条视线上时亮度会加到几百：进泛光之前压到 14 以内（暗处几乎不变），顺手把算坏的像素清成黑
composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() { vec3 c = texture2D(tDiffuse, vUv).rgb; float m = max(c.r, max(c.g, c.b)); if (isnan(m) || isinf(m) || m < 0.0) { c = vec3(0.0); m = 0.0; } gl_FragColor = vec4(c / (1.0 + m / 14.0), 1.0); }` }));
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.34, 0.44, 0.83); composer.addPass(bloom);
// three 自带的泛光把高斯核截在 1 个标准差上，很亮的点会糊成方块；换成截在 3 个标准差上的核，光晕才是圆的
[2, 3.2, 4.5, 6, 7.5].forEach((sigma, i) => {
  const R = Math.ceil(sigma * 3), old = bloom.separableBlurMaterials[i], m = bloom.getSeperableBlurMaterial(R);
  m.uniforms.gaussianCoefficients.value = Array.from({ length: R }, (_, j) => Math.exp((-0.5 * j * j) / (sigma * sigma)));
  m.uniforms.invSize.value.copy(old.uniforms.invSize.value); bloom.separableBlurMaterials[i] = m; old.dispose();
});
composer.addPass(new OutputPass());
// 镜头和胶片的味道：边缘一点色散、四角略暗、细颗粒（每帧不一样）；上下遮成 2.39:1 的宽银幕
const filmPass = new ShaderPass({ uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uBar: { value: (1 - 1920 / 2.39 / 1080) / 2 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uT, uBar; varying vec2 vUv; ${GLSL}
    void main() { vec2 c = vUv - 0.5, ca = c * vec2(1.0, 0.5625); float r2 = dot(ca, ca); vec2 d = c * r2 * 0.0045;
      vec3 col = vec3(texture2D(tDiffuse, vUv - d).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + d).b) * (1.0 - 0.5 * r2);
      float g = hash(gl_FragCoord.xy * 0.731 + fract(uT * 7.13) * 91.7) + hash(gl_FragCoord.xy * 1.37 + fract(uT * 3.71) * 57.3) - 1.0;
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = mix(vec3(lum), col, 0.9); col = mix(col, col * col * (3.0 - 2.0 * col), 0.3);
      col *= mix(vec3(0.86, 1.01, 1.11), vec3(1.035, 1.0, 0.94), smoothstep(0.02, 0.6, lum));
      col += g * 0.017 * (0.4 + 0.6 * (1.0 - clamp(lum, 0.0, 1.0)));
      gl_FragColor = vec4(max(col, 0.0) * step(uBar, vUv.y) * step(vUv.y, 1.0 - uBar), 1.0); }` });
composer.addPass(filmPass);

// ── 一帧拍几次再平均（超采样）。每次的时刻在快门开着的那 1/60 秒里错开：动得快的东西拖出运动模糊，没有它，贴着舰体飞的镜头每帧跳几十个像素，是一格一格的。
//    每次的画面再整体错开不到一个像素：比一个像素还细的东西（远处战舰上的灯、窗、板缝）不会这一帧落在像素正中、下一帧落在缝里，一闪一闪的 ──
const SHUTTER = 0.5 / 30, SS = 8;                                                                                 // SS：每帧默认拍几次；镜头里写 ss 可以单独定
const jit = (i, g) => ((0.5 + (i + 1) * g) % 1) - 0.5;                                                            // 第 i 次错开多少个像素（±0.5 以内，铺得匀的一串数）
const mbRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
const mbScene = new THREE.Scene(), mbCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mbQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); mbQuad.frustumCulled = false; mbScene.add(mbQuad);
const mbVert = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const mbAdd = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, uK: { value: 1 } }, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  vertexShader: mbVert, fragmentShader: `uniform sampler2D tDiffuse; uniform float uK; varying vec2 vUv; void main() { vec3 c = texture2D(tDiffuse, vUv).rgb; gl_FragColor = vec4(c * c * uK, 1.0); }` });   // 按光的强弱平均（先平方回线性），不是按屏幕上的数值平均
const mbOut = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: mbRT.texture } }, depthTest: false, depthWrite: false,
  vertexShader: mbVert, fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = vec4(sqrt(max(texture2D(tDiffuse, vUv).rgb, 0.0)), 1.0); }` });

// ── 镜头：一个镜头一行 ──
// anchor：w = 世界坐标；d = 机位和注视点都相对水滴；wd = 机位在世界坐标，盯着水滴；s = 相对某一艘战舰；sl = 相对一艘转了向的战舰，机位、注视点和"上"都按它的舰体坐标给；do = 绕着水滴转。up：画面的"上"朝哪（默认 +y）
const BRONZE = ships[(ROWS - 1) * COLS + COLS - 1];                   // 逃出去的两艘里靠外的一艘（"青铜时代"号）
// bl：远景虚化的半径（像素，镜头开头和结尾各一个值）——镜头贴着水滴对焦时，身后的舰队是虚的；lm：虚化时把舰上的灯调亮几倍，虚掉以后还是一片光点
export const SHOTS = [
  // 弧形滑轨从龙骨下绕出，切到双环舰的三分之四侧影。
  { a: 0, b: 5.6, anchor: "s", ship: ships[1060], up: [0, 0, -1], nt: 1, lin: 1, ss: 16,
    p0: [-0.94, -3.7, 0.92], p1: [-0.74, 2.18, 1.04], arc: [-0.12, 0, -0.21],
    l0: [0.2, 0.19, -0.06], l1: [0.14, 5.13, 0.31], f0: 53, f1: 47, roll: [-9, 5] },
  { a: 5.6, b: 12, anchor: "s", ship: ships[2000], up: [-0.5, 0.06, -0.87], nt: 1, lin: 1,
    p0: [9.8, -4.6, -6.18], p1: [10.8, 3.6, -7.29], arc: [-0.32, 0.32, -0.45],
    l0: [0, 0.24, -0.66], l1: [0, 1.02, -0.5], f0: 43, f1: 38, roll: [-8, 4] },
  // 冰冷的镜面逐渐占满画面，推近过程中保持对焦在反射的阵列上。
  { a: 12, b: 19, anchor: "d", p0: [-0.38, 0.064, -0.39], p1: [-0.055, 0.009, -0.166],
    arc: [-0.035, -0.029, 0.025], l0: [0.035, 0.002, 0], l1: [0.002, 0, 0], f0: 24, f1: 17, bl: [5, 17], lm: 4, roll: [-6, 2] },
  { a: 19, b: 26, anchor: "d", p0: [0.085, 0.015, 0.115], p1: [-0.017, -0.014, 0.104],
    arc: [0.011, -0.01, 0.008], l0: [0.003, -0.001, 0], l1: [0, 0, 0], f0: 23, f1: 21, roll: [7, -4] },
  { a: 26, b: 38, anchor: "d", p0: [-0.017, -0.014, 0.104], p1: [-0.006, 0.003, 0.032],
    arc: [0.007, 0.002, -0.009], l0: [0, 0, 0], l1: [-0.004, 0.001, 0], f0: 21, f1: 14, roll: [-4, -13] },
  { a: 38, b: 44.2, anchor: "wd", p0: [0.049, 0.025, -1280.095], p1: [-0.021, 0.024, -1280.142],
    l0: [0, 0, 0], l1: [0, 0, 0], f0: 24, f1: 34, bl: [14, 11], lm: 4, roll: [-5, 0] },
  // 双塔之间的短暂安静。第一声过后切到舰外，利用第一排战舰压缩纵深。
  { a: 44.2, b: 46.5, anchor: "s", ship: order[0], up: [0, 0, -1], lin: 1,
    p0: [-0.69, 3.92, -0.92], p1: [-0.16, 3.23, -1.11], l0: [0.06, 0, -0.91], l1: [0, 0, -0.93], f0: 44, f1: 43, roll: [3, 0], kick: [order[0].hit, 1.2] },
  { a: 46.5, b: 48.8, anchor: "s", ship: order[0], lin: 1,
    p0: [13, 6, -15], p1: [44, 16, -39], arc: [4, -3, 1], l0: [-2, -0.5, 0], l1: [-27, 0, 0],
    f0: 40, f1: 45, roll: [-17, -7], kick: [order[0].boom, 0.52] },
  { a: 48.8, b: 51, anchor: "s", ship: order[8], lin: 1,
    p0: [-16, 4, -20], p1: [8, 2.5, -13], arc: [0, 0, 1],
    l0: [117, -0.5, 0], l1: [92, 0, 0], f0: 24, f1: 21, roll: [-7, -11] },
  // 先看船坞，再贴到舷号，最后一刀让出整段舰体。
  { a: 51, b: 53, anchor: "s", ship: order[22], up: [0, 0, -1], lin: 1,
    p0: [8.85, 4.2, -2.8], p1: [6.22, 0.45, -1.65], l0: [0, 0.3, -0.1], l1: [0, -1.79, -0.1],
    f0: 42, f1: 40, roll: [6, 1] },
  { a: 53, b: 54, anchor: "s", ship: order[22], up: [0, 0, -1], lin: 1,
    p0: [3.48, -0.58, -0.94], p1: [3.19, -0.78, -0.87], l0: [1, -1.93, -0.14], l1: [1, -1.97, -0.06],
    f0: 34, f1: 34, kick: [order[22].hit, 1.45] },
  { a: 54, b: 54.9, anchor: "s", ship: order[22], up: [0, 0, -1], lin: 1,
    p0: [6, 0.28, -1.72], p1: [7.9, 1.3, -2.12], l0: [0, -1.9, -0.1], l1: [0, -1.9, -0.1],
    f0: 40, f1: 40, roll: [2, 6], kick: [order[22].boom, 1.4] },
  // 与燃烧前沿并行，前方是刚被击穿的舰体，后方是爆炸。随后交代整次折返。
  { a: 54.9, b: 57.1, anchor: "w", lin: 1, ss: 12, shutter: 0.14,
    p0: [-764, -419, -108], p1: [-1392, -426, -142], arc: [55, -12, 0],
    l0: [317, -435, 0], l1: [-1015, -403, 0], f0: 24, f1: 30, roll: [13, -4] },
  { a: 57.1, b: 60.5, anchor: "w", p0: [-2770, -315, -560], p1: [-2650, -363, -413],
    l0: [-1890, -399, 0], l1: [-1910, -380, 0], f0: 41, f1: 44, roll: [4, -8] },
  // 从一艘刚开始转向的舰旁看火线横扫，紧接着升到阵列上方。
  { a: 60.5, b: 62.4, anchor: "w", lin: 1, up: [0, 0, -1],
    p0: [18, -279, -8], p1: [21, -280, -7], l0: [14, -336, 12.5], l1: [14, -341, 3.8], f0: 45, f1: 44, roll: [3, -6] },
  { a: 62.4, b: 66.5, anchor: "w", lin: 1, p0: [-530, 218, -610], p1: [150, 490, -720],
    arc: [85, 23, 62], l0: [-45, -326, -20], l1: [75, -195, -20], f0: 53, f1: 49, roll: [14, -5] },
  { a: 66.5, b: 70.5, anchor: "sl", ship: order[1140], up: [0, 0, -1], lin: 1,
    p0: [4.6, 12.4, -3.52], p1: [2.92, 5.46, -1.35], arc: [0.35, -0.45, 0.31],
    l0: [0.6, 1.36, -0.2], l1: [0.4, -3.4, -0.1], f0: 38, f1: 38, roll: [-9, 3], kick: [order[1140].hit, 1.1] },
  { a: 70.5, b: 76.4, anchor: "w", p0: [2390, 50, -2050], p1: [1770, 244, -3740],
    arc: [130, -120, 0], l0: [270, 134, 0], l1: [-180, 145, 0], f0: 45, f1: 41, roll: [-11, 0] },
  { a: 76.4, b: 81, anchor: "sl", ship: BRONZE, up: [0, 0, -1], lin: 1, nt: 1,
    p0: [-8.8, 9.2, -0.95], p1: [-5.75, 6.4, -1.38], arc: [0.25, -0.25, -0.3],
    l0: [32.75, -24.5, -1.75], l1: [32.75, -24.5, -1.75], f0: 40, f1: 40, roll: [4, -2] },
  { a: 81, b: 91, anchor: "do", hold: T.leave, p0: [0.093, 150, 6], p1: [0.15, -14, 9],
    l0: [0, 0, 0], l1: [0, 0, 0], f0: 23, f1: 26, bl: [9, 6], roll: [-5, 0] },
  { a: 91, b: 100, anchor: "w", p0: [1500, 300, -1800], p1: [1700, 340, -2100],
    l0: [-2700, -120, 700], l1: [-2700, -120, 700], f0: 36, f1: 36 },
];

const A = V(), B = V(), LOOK = V(), BX = V(), BY = V(), BZ = V();
let BL = 0, LM = 1, NT = false;                                                                                   // 当前镜头的虚化半径和灯光倍数
function setCamera(t) {
  const s = SHOTS.find((x) => t < x.b) || SHOTS[SHOTS.length - 1], u = Math.min(1, Math.max(0, (t - s.a) / (s.b - s.a))), p = s.lin ? u : smooth(u);
  BL = s.bl ? s.bl[0] + (s.bl[1] - s.bl[0]) * p : 0; LM = s.lm || 1; NT = !!s.nt;                       // nt：这个镜头里不画水滴的光点和尾迹
  camera.position.copy(A.fromArray(s.p0).lerp(B.fromArray(s.p1), p)); LOOK.fromArray(s.l0).lerp(B.fromArray(s.l1), p);
  // arc 是轨迹中点相对直线的偏移，横摇的注视点独立于轨迹。
  if (s.arc) camera.position.addScaledVector(A.fromArray(s.arc), 4 * p * (1 - p));
  if (s.anchor === "d" || s.anchor === "wd") { dropPos(t, DP); LOOK.add(DP); if (s.anchor === "d") camera.position.add(DP); }
  if (s.anchor === "s") { posAt(s.ship, t, A); camera.position.add(A); LOOK.add(A); }
  if (s.anchor === "sl") { posAt(s.ship, t, A); turnAt(s.ship, t, camera.position).add(A); turnAt(s.ship, t, LOOK).add(A); }
  if (s.anchor === "do") { dropPos(Math.min(t, s.hold), DP); BZ.copy(SUN); BX.crossVectors(UP, BZ).normalize(); BY.crossVectors(BZ, BX);          // 这种镜头的 p0、p1 是（半径, 方位角, 仰角）；方位角 0 = 在水滴背着太阳的一侧
    const r = camera.position.x, az = (camera.position.y * Math.PI) / 180, el = (camera.position.z * Math.PI) / 180;
    camera.position.copy(DP).addScaledVector(BZ, -r * Math.cos(el) * Math.cos(az)).addScaledVector(BX, r * Math.cos(el) * Math.sin(az)).addScaledVector(BY, r * Math.sin(el)); LOOK.add(DP); }
  if (s.up) camera.up.fromArray(s.up); else camera.up.set(0, 1, 0);
  if (s.anchor === "sl") turnAt(s.ship, t, camera.up);
  camera.lookAt(LOOK);
  if (s.roll) camera.rotateZ(THREE.MathUtils.degToRad(THREE.MathUtils.lerp(...s.roll, p)));
  // 冲击只传给当前机位。两轴阻尼不同，避免持续手持晃动。
  if (s.kick && t >= s.kick[0]) {
    const dt = t - s.kick[0], k = s.kick[1] * 0.009 * Math.exp(-7.6 * dt);
    camera.rotateX(k * Math.sin(48 * dt));
    camera.rotateY(k * 0.55 * Math.sin(67 * dt));
  }
  camera.fov = s.f0 + (s.f1 - s.f0) * p; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  renderer.toneMappingExposure = s.ex || 1;
}

// 挑出离镜头注视点最近、最亮的 4 个火球，给周围的战舰打一层暖光
function pickLights(t) {
  const best = [[0, null, 0], [0, null, 0], [0, null, 0], [0, null, 0]];
  for (let i = lower(booms, t - 2.5); i < NH && booms[i] <= t; i++) {
    const s = byBoom[i], age = t - s.boom, I = 90 * (1 - age / 2.5) ** 2 * (1 + 3 * Math.exp(-age * 18)), score = I / (1 + s.B.distanceToSquared(LOOK) / 6400);
    let j = 3; if (score <= best[3][0]) continue;
    while (j > 0 && best[j - 1][0] < score) { best[j] = best[j - 1]; j--; }
    best[j] = [score, s, I];
  }
  best.forEach((b, i) => (b[1] ? LIGHTS[i].set(b[1].B.x, b[1].B.y, b[1].B.z, b[2]) : LIGHTS[i].set(0, 0, 0, 0)));
}

function renderAt(t) {
  const ld = LOOKDEV && LOOKDEV[Math.min(LOOKDEV.length - 1, Math.floor(t))], s = SHOTS.find((x) => t < x.b) || SHOTS[SHOTS.length - 1], n = ld ? 1 : s.ss || SS;
  const shutter = s.shutter ? s.shutter / 30 : SHUTTER;
  const clampT = (x) => Math.min(Math.max(x, s.a), s.b - 1e-4), tc = ld ? ld.t : t;                                // 采样的时刻不越过镜头的头尾，切点那一帧才不会混进上一个镜头
  if (n <= 1) { U.uT0.value = tc - shutter / 2; U.uT1.value = tc + shutter / 2; U.uVPon.value = 0; composer.renderToScreen = true; drawAt(t, t, ld); }
  else {
    U.uT0.value = clampT(t - shutter / 2); U.uT1.value = clampT(t + shutter / 2); U.uVPon.value = 1;               // 快门打开、关上那两个时刻的镜头：飞溅物的拖尾要用
    setCamera(U.uT0.value); U.uVP0.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    setCamera(U.uT1.value); U.uVP1.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    composer.renderToScreen = false; const ac = renderer.autoClear;
    for (let i = 0; i < n; i++) {
      const jx = jit(i, 0.7548776662466927), jy = jit(i, 0.5698402909980532); camera.setViewOffset(W, H, jx, jy, W, H); nearCam.setViewOffset(W, H, jx, jy, W, H);
      drawAt(clampT(t + ((i + 0.5) / n - 0.5) * shutter), t, null);
      mbAdd.uniforms.tDiffuse.value = composer.readBuffer.texture; mbAdd.uniforms.uK.value = 1 / n; mbQuad.material = mbAdd;
      renderer.setRenderTarget(mbRT); renderer.autoClear = false; if (i === 0) { renderer.setClearColor(0x000000, 1); renderer.clear(); } renderer.render(mbScene, mbCam); renderer.autoClear = ac;
    }
    mbQuad.material = mbOut; renderer.setRenderTarget(null); renderer.render(mbScene, mbCam);
    camera.clearViewOffset(); nearCam.clearViewOffset(); setCamera(t);                                                                                               // 字幕层要按这一帧正中的机位算位置
  }
  if (window.FILM.onFrame) window.FILM.onFrame(t);
}
let staticReflection = false;
function drawAt(t, tf, ld) {                                                                                      // t：这一次拍的时刻；tf：这一帧的时刻（颗粒按帧变，一帧里几次采样用同一张颗粒）
  if (ld) t = ld.t;                                                                                               // 看模型用的临时机位（lookdev.js），平时是 null
  setCamera(t); U.uTime.value = t;
  if (ld) { const o = ld.s === undefined ? A.set(0, 0, 0) : posAt(ships[ld.s], t, A); camera.position.fromArray(ld.p).add(o); camera.up.fromArray(ld.up || [0, 1, 0]); camera.lookAt(LOOK.fromArray(ld.l).add(o)); camera.fov = ld.f || 40; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); BL = 0; }
  { const sh = ld ? null : SHOTS.find((x) => t < x.b) || SHOTS[SHOTS.length - 1]; shadowTurned(sh && sh.anchor === "sl" ? sh.ship : null); }
  wreckage.visible = t >= byBoom[0].boom && t < booms[NH - 1] + 6.3;
  pickLights(t); pickLOD(t);
  dropPos(t, DP); dropDir(t, DD);
  const pxMain = (2 * Math.tan((camera.fov * Math.PI) / 360)) / H, dist = camera.position.distanceTo(DP);
  const lit = smooth((t - T.ignite) / 0.6) * (1 - smooth(t - LAST - 3) * (1 - smooth((t - T.face + 0.3) / 0.6)));   // 光环：加速、转向的时候才有；打完停下来的那几秒是灭的
  const speed = dropPos(t - 0.02, TMP).distanceTo(DP) / 0.02, moving = speed > 0.01;
  sky.position.copy(camera.position);

  // 近景的水滴和光环
  // 近景在水滴自身坐标系作画，三米的镜面不再受上百公里的坐标舍入影响。
  const close = dist < 60; near.visible = close;
  drop.position.set(0, 0, 0); drop.quaternion.setFromUnitVectors(UP, DD);
  const ph = ((Math.max(0, t - T.ignite) * 2.5) % 1), hr = RMAX * (0.15 + 1.45 * Math.pow(ph, 0.7)), hi = lit * Math.pow(1 - ph, 1.3);
  HC.copy(HB).lerp(HY, smooth(ph / 0.55)).lerp(HR, smooth((ph - 0.45) / 0.45));
  halo.position.set(0, 0, 0).addScaledVector(DD, -HALF * (1.0 + 0.5 * ph)); halo.quaternion.setFromUnitVectors(FWD, DD); halo.scale.setScalar(hr / 0.6); halo.visible = lit > 0;
  halo.material.uniforms.uCol.value.setRGB(HC.r * hi, HC.g * hi, HC.b * hi); halo.material.uniforms.uHot.value = 4 * hi * hi;
  const du = drop.material.uniforms; du.uHaloP.value.copy(halo.position); du.uHaloN.value.copy(DD); du.uHaloR.value = hr; du.uHaloW.value = halo.material.uniforms.uW.value = 1 + 14 * ph * ph; du.uHaloC.value.setRGB(HC.r * hi, HC.g * hi, HC.b * hi);
  haloGlow.position.copy(halo.position); haloGlow.scale.setScalar(hr * 5); haloGlow.material.color.setRGB(0.13 * HC.r * hi, 0.13 * HC.g * hi, 0.13 * HC.b * hi); haloGlow.visible = lit > 0;

  // 远景里代表水滴的光点和尾迹：尾迹是它刚刚走过的那段折线。激光打上来的那一下，镜面把它反射成一片强光
  const far01 = smooth((dist - 4) / 10), fl = Math.exp(-(((t - T.laser) / 0.28) ** 2)), g0 = lit * far01;
  dot.position.copy(DP); dot.scale.setScalar(0.014 * (1 + 3.5 * fl)); dot.material.color.setRGB(1.2 * g0 + 30 * fl, 2.4 * g0 + 30 * fl, 7 * g0 + 34 * fl); dot.visible = g0 + fl > 0.001 && !NT;
  beam.position.copy(DP); beam.scale.set(0.001 + 0.9 * fl, 0.007, 1); beam.material.color.setRGB(8 * fl, 13 * fl, 26 * fl); beam.visible = fl > 0.001;
  // 尾迹留多长时间：前几个队列留 0.1 秒以上；后来它在四散的战舰之间来回折，留得太长就是一团乱线，缩到一帧曝光的长短
  const tw = Math.min(0.6, Math.max(0.1 - 0.078 * smooth((t - 60) / 5), 40 / Math.max(speed, 1))), pa = trailGeo.attributes.position, ca = trailGeo.attributes.color;
  for (let i = 0; i <= TR; i++) {
    const f = i / TR; dropPos(t - f * tw, A); dropPos(t - f * tw - 0.004, B); B.subVectors(A, B); TMP2.copy(camera.position).sub(A);
    const hw = Math.max(0.007, TMP2.length() * pxMain * 1.6) * Math.pow(1 - f, 0.6), g = (1 - f) ** 2 * (speed > 60 ? 1 : far01);
    B.cross(TMP2); if (B.lengthSq() > 1e-12) B.normalize().multiplyScalar(hw); else B.set(0, 0, 0);
    pa.setXYZ(2 * i, A.x + B.x, A.y + B.y, A.z + B.z); pa.setXYZ(2 * i + 1, A.x - B.x, A.y - B.y, A.z - B.z);
    ca.setXYZ(2 * i, 0.5 * g, 1.1 * g, 3.4 * g); ca.setXYZ(2 * i + 1, 0.5 * g, 1.1 * g, 3.4 * g);
  }
  pa.needsUpdate = true; ca.needsUpdate = true; trail.visible = moving && !NT;

  // 出发前舰队、星空、探测器的位置固定，六面倒影可复用。光环反射另算。
  if (dist < 8 && (!staticReflection || t > T.go)) {
    staticReflection = t <= T.go;
    // 镜面里的世界：在水滴的位置朝六个方向各拍一张，星空、灯光和火单独调亮一点，镜面才看得出是镜面
    const dv0 = dot.visible, tv0 = trail.visible; dot.visible = trail.visible = false;
    const vp0 = U.uVPon.value; U.uVPon.value = 0; U.uPx.value = 2 / 1024; U.uHalf.value.set(512, 512); U.uSky.value = 2.4; U.uLamp.value = 3; U.uFire.value = 2.5; cubeCam.position.copy(DP); sky.position.copy(DP); cubeCam.update(renderer, far);
    U.uSky.value = 1; U.uFire.value = 1; U.uVPon.value = vp0; U.uHalf.value.set(W / 2, H / 2); sky.position.copy(camera.position); dot.visible = dv0; trail.visible = tv0;
  }
  // 景深只在镜头贴着水滴时有：水滴一飞远，焦点就落到远处，虚化收掉
  const focus = 1 - smooth((dist - 1) / 150), blur = BL * focus;
  blurH.enabled = blurV.enabled = blur > 0.3; blurH.uniforms.uR.value = blurV.uniforms.uR.value = blur;
  U.uPx.value = pxMain; U.uLamp.value = 1 + (LM - 1) * focus;
  nearCam.position.copy(camera.position).sub(DP); nearCam.quaternion.copy(camera.quaternion); nearCam.fov = camera.fov; nearCam.updateProjectionMatrix(); nearCam.updateMatrixWorld();
  filmPass.uniforms.uT.value = tf;
  composer.render();
}

// 给字幕层用的：还剩多少艘；某艘战舰（按被击中的顺序）、逃出去的两艘、水滴此刻在画面上的位置
const ESCTAG = [V(0, 7.0, 0), V(0, -0.3, -1.75)];                                                                  // 逃出去的两艘，名牌的引线从舰体的哪一点起（舰体坐标）："量子"号在舰首前面，"青铜时代"号在舰桥上方
const PJ = V(), toScreen = (v) => { v.project(camera); return { x: (v.x * 0.5 + 0.5) * W, y: (0.5 - v.y * 0.5) * H, front: v.z < 1 }; };
window.FILM = { T, N, ROWS, COLS,
  remaining: (t) => N - lower(booms, t),
  hitTime: (k) => order[k].hit, boomTime: (k) => order[k].boom,
  shipScreen: (k, t) => toScreen(posAt(order[k], t, PJ)),
  escScreen: (i, t) => { const s = ships[(ROWS - 1) * COLS + COLS - ESC + i]; return toScreen(turnAt(s, t, PJ.copy(ESCTAG[i])).add(posAt(s, t, A))); },
  dropScreen: (t) => toScreen(dropPos(t, PJ)),
  onFrame: (window.FILM && window.FILM.onFrame) || null };
if (LOOKDEV) { const st = document.createElement("style"); st.textContent = ".hud, .tag, #black { display: none !important; }"; document.head.appendChild(st); }
// 片尾（compositions/end*.html）用同一个场景当背景：画布上写 data-t0、data-tk，片尾的第 s 秒画的是正片的第 t0 + s × tk 秒。正片不写，就是原样
const CV = document.getElementById("stage"), T0 = Number(CV.dataset.t0 || 0), TK = Number(CV.dataset.tk || 1);
window.addEventListener("hf-seek", (e) => renderAt(T0 + e.detail.time * TK));
renderAt(T0);
