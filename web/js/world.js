// 礦坑世界：一整片可以挖的岩層（3D 密度場 + marching cubes），區塊串流。
// 地形：中央大廳 + 幾條往外、慢慢往下延伸的天然洞道，沿途有大洞窟；其餘都是實心岩石，玩家想挖哪就挖哪。
// 生物發光：地上的發光菇、岩壁晶簇、洞頂垂絲、新挖岩面裡的礦色晶粒（越靠近礦越多）。
// 依賴：THREE（全域 T）、THREE.triTable（examples/js/objects/MarchingCubes.js）。
(function (root) {
  const T = root.THREE;
  // ---- 小工具：雜湊、2D/3D 雜訊 ----
  // 整數雜湊：每個瀏覽器、伺服器算出來都一模一樣（Math.sin 在不同 JS 引擎的尾數可能不同，會讓礦脈分布對不上）
  let SEEDMIX = 0;
  function ih(x, y, z) { let h = (Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1440662683) ^ SEEDMIX) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 2246822519); h ^= h >>> 15; return (h >>> 0) / 4294967296; }
  const hash = (x, y) => ih(Math.floor(x * 64), Math.floor(y * 64), 7);
  const h3 = (x, y, z) => ih(x, y, z);
  function noise3(x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz), L = (a, b, t) => a + (b - a) * t;
    return L(L(L(h3(ix, iy, iz), h3(ix + 1, iy, iz), u), L(h3(ix, iy + 1, iz), h3(ix + 1, iy + 1, iz), u), v),
             L(L(h3(ix, iy, iz + 1), h3(ix + 1, iy, iz + 1), u), L(h3(ix, iy + 1, iz + 1), h3(ix + 1, iy + 1, iz + 1), u), v), w);
  }
  // 只用加減乘除和 sqrt（IEEE 規定要精確捨入）寫的 sin/cos/長度：每個 JS 引擎結果都一樣，礦坑形狀才會全服一致
  function dsin(x) { const TP = 6.283185307179586; x = x - Math.floor(x / TP + 0.5) * TP; const x2 = x * x;
    return x * (1 - x2 / 6 * (1 - x2 / 20 * (1 - x2 / 42 * (1 - x2 / 72 * (1 - x2 / 110 * (1 - x2 / 156)))))); }
  const dcos = x => dsin(x + 1.5707963267948966);
  const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lin = hex => new T.Color(hex).convertSRGBToLinear();

  // 礦種（科幻原創命名）：1 藍晶、2 翠晶、3 熔晶、4 虹晶
  const ORE = [null,
    {name:'藍晶', hex:0x3ee8ff, hard:0.8},
    {name:'翠晶', hex:0x5dff9a, hard:1.3},
    {name:'熔晶', hex:0xffa63e, hard:1.9},
    {name:'虹晶', hex:0xff4fd8, hard:2.6}];

  // opt.seed：世界建立時伺服器隨機抽的種子（32 位元整數）。同一個種子 = 同一座礦：地形、礦脈分布完全一樣。
  function makeWorld(scene, opt = {}) {
    const SEED = (opt.seed >>> 0) || 1; SEEDMIX = Math.imul(SEED, 2654435761) | 0;
    const C = 0.6, CH = 12, NY = 48, PY = NY + 1, YB = -14.4, CW = CH * C, RMAX = opt.radius || 220;
    const KEY = (cx, cz) => (cx + 2048) * 4096 + (cz + 2048);
    // ---- 天然洞道：從大廳往外蜿蜒、慢慢往下；每隔一段鼓成一個大洞窟 ----
    const HALL = {x:0, y:3.6, z:0, rx:14, ry:6.2, rz:17};
    const worms = [], wormIdx = new Map();
    { let s = SEED * 9301 + 49297; const r = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
      const N = 6;
      for (let w = 0; w < N; w++) {
        let a = (w / N) * Math.PI * 2 + (r() - 0.5) * 0.6, p = {x:dcos(a) * HALL.rx * 0.8, y:1.6, z:dsin(a) * HALL.rz * 0.8}, dy = -0.03 - r() * 0.05;
        const len = 120 + r() * 110, pts = [];
        for (let s2 = 0; s2 < len; s2++) {
          const big = s2 > 25 && (s2 % 47) > 38 ? 1 : 0;                 // 大洞窟段
          const rad = 2.6 + dsin(s2 * 0.13 + w) * 0.5 + big * (3.5 + r() * 1.5);
          pts.push({x:p.x, y:p.y, z:p.z, r:rad, big});
          a += (noise3(s2 * 0.05, w * 3.1, SEED) - 0.5) * 0.22;
          p.x += dcos(a); p.z += dsin(a); p.y = Math.max(-9, Math.min(4, p.y + dy + (noise3(s2 * 0.07, w, 5) - 0.5) * 0.08));
          if (len3(p.x, 0, p.z) > RMAX - 12) break;
        }
        worms.push(pts);
        for (const q of pts) { const m = q.r + 2; for (let cz = Math.floor((q.z - m) / CW); cz <= Math.floor((q.z + m) / CW); cz++) for (let cx = Math.floor((q.x - m) / CW); cx <= Math.floor((q.x + m) / CW); cx++) { const k = KEY(cx, cz); let l = wormIdx.get(k); if (!l) wormIdx.set(k, l = []); l.push(q); } }
      } }
    // ---- 礦藏：每個區塊（一整根柱子）藏幾團；越深越遠，好礦越多 ----
    const blobCache = new Map();
    function blobsOf(cx, cz) {
      const k = KEY(cx, cz); let l = blobCache.get(k); if (l) return l; blobCache.set(k, l = []);
      let s = ((cx * 73856093) ^ (cz * 19349663) ^ (SEED * 83492791)) >>> 0 || 1; const r = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
      const mx = (cx + 0.5) * CW, mz = (cz + 0.5) * CW, far = Math.min(1, Math.sqrt(mx * mx + mz * mz) / RMAX);
      if (far > 1) return l;                                                    // 邊界外不放礦：礦坑是有限的
      const n = 2 + (r() < 0.5 ? 1 : 0) + (r() < far ? 1 : 0);
      for (let q = 0; q < n; q++) {
        const x = cx * CW + 0.8 + r() * (CW - 1.6), z = cz * CW + 0.8 + r() * (CW - 1.6), y = -12 + r() * 21, rad = 0.8 + r() * 0.9 + far * 0.5;
        if (Math.sqrt(x * x + z * z) > RMAX - rad - 1) continue;                // 礦藏整團都要在邊界內
        const deep = smooth(6, -12, y), u = r();
        const t = u < 0.03 + deep * 0.08 + far * 0.08 ? 4 : u < 0.12 + deep * 0.15 + far * 0.1 ? 3 : u < 0.4 + deep * 0.1 ? 2 : 1;
        l.push({x, y, z, rad, t});
      }
      return l;
    }
    // ---- 密度：>0 是岩石 ----
    function baseD(x, y, z, j) {
      if (j === 0 || j === NY || x * x + z * z > RMAX * RMAX) return 9;      // 底岩、頂岩、世界邊界：挖不動，礦坑不會往外無限延伸            // 底岩、頂岩、世界邊緣：挖不動
      const n = noise3(x * 0.18, y * 0.22, z * 0.18) - 0.5, n2 = noise3(x * 0.6 + 7, y * 0.6, z * 0.6) - 0.5;
      let v = 2.2;
      const q = len3((x - HALL.x) / HALL.rx, (y - HALL.y) / HALL.ry, (z - HALL.z) / HALL.rz);
      if (q < 1.6) v = Math.min(v, Math.max((q - 1) * 9 + n * 3 + n2, (0 - y) * 3 + n2 * 0.6));   // 大廳＋平的地板
      const l = wormIdx.get(KEY(Math.floor(x / CW), Math.floor(z / CW)));
      if (l) for (const p of l) { const d = len3(x - p.x, (y - p.y) * 1.15, z - p.z) - p.r; if (d < 2) { const fy = p.y - p.r * (p.big ? 0.45 : 0.62);
        v = Math.min(v, Math.max(d * 2.2 + n * 2.4 + n2 * 0.8, (fy - y) * 3 + n2 * 0.5)); } }
      return Math.max(-1.5, Math.min(2.2, v));
    }
    const store = new Map(); let lastK = -1, lastS = null;
    const li = (i, j, k) => i + CH * (j + PY * k);
    function genChunk(cx, cz) {
      const N = CH * PY * CH, d = new Float32Array(N), m = new Uint8Array(N), u = new Uint8Array(N);
      for (let k = 0; k < CH; k++) for (let i = 0; i < CH; i++) for (let j = 0; j < PY; j++) d[li(i, j, k)] = baseD((cx * CH + i) * C, YB + j * C, (cz * CH + k) * C, j);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const bl of blobsOf(cx + a, cz + b)) {
        const i0 = Math.max(0, Math.floor((bl.x - bl.rad) / C) - cx * CH), i1 = Math.min(CH - 1, Math.ceil((bl.x + bl.rad) / C) - cx * CH);
        const k0 = Math.max(0, Math.floor((bl.z - bl.rad) / C) - cz * CH), k1 = Math.min(CH - 1, Math.ceil((bl.z + bl.rad) / C) - cz * CH);
        const j0 = Math.max(1, Math.floor((bl.y - bl.rad - YB) / C)), j1 = Math.min(NY - 1, Math.ceil((bl.y + bl.rad - YB) / C));
        for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const px = (cx * CH + i) * C, py = YB + j * C, pz = (cz * CH + k) * C, n = li(i, j, k);
          const ex = px - bl.x, ey = (py - bl.y) * 1.2, ez = pz - bl.z;
          if (d[n] > 0 && d[n] < 8 && Math.sqrt(ex * ex + ey * ey + ez * ez) + noise3(px * 1.3, py * 1.3, pz * 1.3) * 0.5 < bl.rad) { m[n] = bl.t; d[n] += ORE[bl.t].hard; }
        }
      }
      return {d, m, u, dirty:false};
    }
    function chunk(cx, cz) { const k = KEY(cx, cz); if (k === lastK) return lastS; let s = store.get(k); if (!s) { s = genChunk(cx, cz); store.set(k, s); } lastK = k; lastS = s; return s; }
    const dAt = (i, j, k) => { if (j < 0 || j > NY) return 9; const cx = Math.floor(i / CH), cz = Math.floor(k / CH); return chunk(cx, cz).d[li(i - cx * CH, j, k - cz * CH)]; };
    function sample(x, y, z) {
      const fx = x / C, fy = (y - YB) / C, fz = z / C, i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz);
      if (j < 0 || j >= NY) return 9;
      const u = fx - i, v = fy - j, w = fz - k, L = (a, b, t) => a + (b - a) * t, g = (a, b, c) => dAt(i + a, j + b, k + c);
      return L(L(L(g(0,0,0), g(1,0,0), u), L(g(0,1,0), g(1,1,0), u), v), L(L(g(0,0,1), g(1,0,1), u), L(g(0,1,1), g(1,1,1), u), v), w);
    }
    function oreProx(x, y, z) { let best = 9, bt = 0; const cx = Math.floor(x / CW), cz = Math.floor(z / CW);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const bl of blobsOf(cx + a, cz + b)) { const d = Math.hypot(x - bl.x, (y - bl.y) * 1.2, z - bl.z) - bl.rad; if (d < best) { best = d; bt = bl.t; } }
      return [best, bt]; }

    // ---- 外觀 ----
    const rockDeep = lin(0x23283f), rockMid = lin(0x3c4466), rockHi = lin(0x687292), moss = lin(0x2a8a80), fresh = lin(0x7a8298);
    const rockMat = new T.MeshStandardMaterial({vertexColors:true, roughness:0.92, metalness:0.05, side:T.DoubleSide});
    rockMat.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_COLOR\n vColor.rgb = color.rgb;\n#endif'); };
    const oreLin = ORE.map(o => o && lin(o.hex));
    // 共用的 InstancedMesh 池（所有區塊的裝飾合在一起，一個池一次 draw call）
    function pool(geo, mat, max) { const im = new T.InstancedMesh(geo, mat, max); im.instanceColor = new T.InstancedBufferAttribute(new Float32Array(max * 3), 3); im.count = 0; im.frustumCulled = false; scene.add(im); return im; }
    const glowMat = () => new T.MeshBasicMaterial({color:0xffffff, toneMapped:false});
    const P = {
      fleck: pool(new T.OctahedronGeometry(0.035, 0), glowMat(), 8000),
      cap: pool((() => { const g = new T.SphereGeometry(0.22, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1, 0.55, 1); return g; })(), glowMat(), 3000),
      stalk: pool(new T.CylinderGeometry(0.035, 0.06, 1, 5).translate(0, 0.5, 0), new T.MeshStandardMaterial({color:0x8fa0c8, roughness:0.6, emissive:0x223355}), 3000),
      crystal: pool(new T.ConeGeometry(0.12, 1, 5).translate(0, 0.5, 0), glowMat(), 3000),
      strand: pool(new T.CylinderGeometry(0.015, 0.006, 1, 4).translate(0, -0.5, 0), glowMat(), 3000),
    };
    const deco = new Map();   // 區塊 key → {fleck:[], cap:[], crystal:[], strand:[]}
    let decoDirty = false;
    const m4 = new T.Matrix4(), q4 = new T.Quaternion(), s3 = new T.Vector3(), p3 = new T.Vector3(), up = new T.Vector3(0, 1, 0), c3 = new T.Color(), nv = new T.Vector3();
    const CAPC = [lin(0x3ef2d0), lin(0x6fb6ff), lin(0xff4fd8), lin(0xb48cff)];
    function rebuildDeco() {
      if (!decoDirty) return; decoDirty = false;
      const n = {fleck:0, cap:0, stalk:0, crystal:0, strand:0};
      const put = (name, pos, quat, scl, col) => { const im = P[name]; if (n[name] >= im.instanceMatrix.count) return; m4.compose(pos, quat, scl); im.setMatrixAt(n[name], m4); im.setColorAt(n[name], col); n[name]++; };
      for (const d of deco.values()) {
        for (let i = 0; i < d.fleck.length; i += 8) { const f = d.fleck; q4.setFromEuler(new T.Euler(hash(i, f[i]) * 6, hash(f[i + 2], i) * 6, 0)); const sc = f[i + 7];
          put('fleck', p3.set(f[i] + f[i + 3] * 0.02, f[i + 1] + f[i + 4] * 0.02, f[i + 2] + f[i + 5] * 0.02), q4, s3.set(sc, sc * 1.7, sc), c3.copy(oreLin[f[i + 6]]).multiplyScalar(0.55 + hash(i, 3) * 0.5)); }
        for (let i = 0; i < d.cap.length; i += 5) { const f = d.cap, h = f[i + 3]; q4.identity();
          put('stalk', p3.set(f[i], f[i + 1], f[i + 2]), q4, s3.set(1, h, 1), c3.setRGB(1, 1, 1));
          put('cap', p3.set(f[i], f[i + 1] + h, f[i + 2]), q4, s3.setScalar(0.6 + h * 0.6), c3.copy(CAPC[f[i + 4]]).multiplyScalar(0.9)); }
        for (let i = 0; i < d.crystal.length; i += 8) { const f = d.crystal; q4.setFromUnitVectors(up, nv.set(f[i + 3], f[i + 4], f[i + 5]).normalize()); const h = f[i + 6];
          put('crystal', p3.set(f[i], f[i + 1], f[i + 2]), q4, s3.set(1, h, 1), c3.copy(CAPC[f[i + 7]]).multiplyScalar(0.7)); }
        for (let i = 0; i < d.strand.length; i += 5) { const f = d.strand; q4.identity();
          put('strand', p3.set(f[i], f[i + 1], f[i + 2]), q4, s3.set(1, f[i + 3], 1), c3.copy(CAPC[f[i + 4]]).multiplyScalar(0.6)); }
      }
      for (const k in P) { P[k].count = n[k]; P[k].instanceMatrix.needsUpdate = true; if (P[k].instanceColor) P[k].instanceColor.needsUpdate = true; }
    }
    // ---- marching cubes：一根柱子一個網格 ----
    const TRI = T.triTable, CORN = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]], EDGE = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
    const P1 = CH + 1, pd = new Float32Array(P1 * PY * P1), pm = new Uint8Array(P1 * PY * P1), pu = new Uint8Array(P1 * PY * P1), pi = (i, j, k) => i + P1 * (j + PY * k);
    const cv = new Float32Array(8), ci = new Int32Array(8), va = new T.Vector3(), vb = new T.Vector3(), vc = new T.Vector3(), col = new T.Color();
    const meshes = new Map(), list = [];
    function meshChunk(cx, cz) {
      for (let a = 0; a <= 1; a++) for (let b = 0; b <= 1; b++) { const s = chunk(cx + a, cz + b);
        for (let k = 0; k < (b ? 1 : CH); k++) for (let i = 0; i < (a ? 1 : CH); i++) for (let j = 0; j < PY; j++) { const src = li(i, j, k), dst = pi(i + a * CH, j, k + b * CH); pd[dst] = s.d[src]; pm[dst] = s.m[src]; pu[dst] = s.u[src]; } }
      chunk(cx, cz).dirty = false;
      const pos = [], mats = [], fr = [], ox = cx * CH, oz = cz * CH;
      for (let k = 0; k < CH; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < CH; i++) {
        let cube = 0;
        for (let c = 0; c < 8; c++) { const n = pi(i + CORN[c][0], j + CORN[c][1], k + CORN[c][2]); ci[c] = n; cv[c] = pd[n]; if (cv[c] > 0) cube |= 1 << c; }
        if (cube === 0 || cube === 255) continue;
        for (let t = cube * 16; TRI[t] !== -1; t += 3) for (let e = 0; e < 3; e++) {
          const [a, b] = EDGE[TRI[t + e]], A = cv[a], B = cv[b], f = A / (A - B);
          pos.push((ox + i + CORN[a][0] + (CORN[b][0] - CORN[a][0]) * f) * C, YB + (j + CORN[a][1] + (CORN[b][1] - CORN[a][1]) * f) * C, (oz + k + CORN[a][2] + (CORN[b][2] - CORN[a][2]) * f) * C);
          const sn = A > 0 ? ci[a] : ci[b]; mats.push(pm[sn]); fr.push(pu[sn]);
        }
      }
      const key = KEY(cx, cz), D = {fleck:[], cap:[], crystal:[], strand:[]}, cl = new Float32Array(pos.length), nrm = new Float32Array(pos.length);
      // 平滑法線
      const acc = new Map(), kf = q => ((pos[q] * 40) | 0) + ',' + ((pos[q + 1] * 40) | 0) + ',' + ((pos[q + 2] * 40) | 0);
      for (let q = 0; q < pos.length; q += 9) { va.fromArray(pos, q); vb.fromArray(pos, q + 3); vc.fromArray(pos, q + 6); const fn = vb.clone().sub(va).cross(vc.clone().sub(va));
        for (let v = 0; v < 3; v++) { const k2 = kf(q + v * 3); const e = acc.get(k2); if (e) e.add(fn); else acc.set(k2, fn.clone()); } }
      for (let q = 0; q < pos.length; q += 3) { const e = acc.get(kf(q)); const l = e.length() || 1; nrm[q] = e.x / l; nrm[q + 1] = e.y / l; nrm[q + 2] = e.z / l; }
      for (let q = 0; q < pos.length; q += 9) {
        va.fromArray(pos, q); vb.fromArray(pos, q + 3); vc.fromArray(pos, q + 6);
        const fn = vb.clone().sub(va).cross(vc.clone().sub(va)).normalize(), upy = fn.y, x = (va.x + vb.x + vc.x) / 3, y = (va.y + vb.y + vc.y) / 3, z = (va.z + vb.z + vc.z) / 3;
        const m = mats[q / 3] || mats[q / 3 + 1] || mats[q / 3 + 2], f = fr[q / 3] || fr[q / 3 + 1] || fr[q / 3 + 2], hq = hash(Math.floor(x * 7.3), Math.floor(z * 5.1 + y * 3.7));
        if (m) { for (let r = 0; r < 3; r++) D.fleck.push(x + (hash(q, r) - 0.5) * 0.5, y + (hash(r, q) - 0.5) * 0.5, z + (hash(q + r, 7) - 0.5) * 0.5, fn.x, fn.y, fn.z, m, 1.6); }
        else if (f) {                       // 新挖開的岩面：越靠近礦，嵌著的礦色晶粒越多
          const [d, bt] = oreProx(x, y, z), pr = smooth(3.4, 0.2, d);
          for (let r = 0; r < 3; r++) if (pr > 0 && hash(Math.floor(x * 9 + r * 3), Math.floor(y * 9 + z * 7)) < pr * 0.3) { const u = hash(q, r + 11), w = hash(r + 13, q) * (1 - u);
            D.fleck.push(va.x + (vb.x - va.x) * u + (vc.x - va.x) * w, va.y + (vb.y - va.y) * u + (vc.y - va.y) * w, va.z + (vb.z - va.z) * u + (vc.z - va.z) * w, fn.x, fn.y, fn.z, bt, 0.6 + pr * 0.7); }
        } else {                            // 天然岩面：長發光植物
          if (upy > 0.82 && hq < 0.05) D.cap.push(x, y, z, 0.25 + hash(q, 2) * 0.7, (hash(q, 5) * 4) | 0);
          else if (Math.abs(upy) < 0.35 && hq < 0.012) D.crystal.push(x, y, z, fn.x, fn.y + 0.3, fn.z, 0.4 + hash(q, 9) * 1.1, (hash(q, 4) * 4) | 0);
          else if (upy < -0.8 && hq < 0.04) D.strand.push(x, y, z, 0.5 + hash(q, 6) * 1.8, (hash(q, 8) * 4) | 0);
        }
        for (let v = 0; v < 3; v++) { const Pv = v === 0 ? va : v === 1 ? vb : vc;
          if (m) col.copy(rockDeep).lerp(oreLin[m], 0.45 + hash(Math.floor(Pv.x * 4), Math.floor(Pv.y * 4 + Pv.z * 4)) * 0.3);
          else { const band = noise3(Pv.x * 0.25, Pv.y * 0.9, Pv.z * 0.25), sp = noise3(Pv.x * 2.1, Pv.y * 2.1, Pv.z * 2.1);
            col.copy(rockDeep).lerp(rockMid, 0.3 + band * 0.6).lerp(rockHi, sp * 0.25);
            if (f) col.lerp(fresh, 0.35); else col.lerp(moss, smooth(0.55, 0.95, nrm[q + v * 3 + 1]) * (0.35 + sp * 0.4)); }
          cl[q + v * 3] = col.r; cl[q + v * 3 + 1] = col.g; cl[q + v * 3 + 2] = col.b; }
      }
      let me = meshes.get(key);
      if (!pos.length) { drop(key); meshes.set(key, null); return; }
      if (!me) { me = new T.Mesh(new T.BufferGeometry(), rockMat); me.receiveShadow = true; scene.add(me); meshes.set(key, me); list.push(me); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nrm, 3)); g.setAttribute('color', new T.BufferAttribute(cl, 3));
      g.computeBoundingSphere(); me.geometry.dispose(); me.geometry = g; deco.set(key, D); decoDirty = true;
    }
    function drop(key) { const me = meshes.get(key); if (me) { scene.remove(me); me.geometry.dispose(); list.splice(list.indexOf(me), 1); } meshes.delete(key); if (deco.delete(key)) decoDirty = true; }

    // ---- 挖：橢球範圍內密度減掉（平頂衰減）；回傳挖出的礦格數 ----
    function carve(p, R, power, ry = 0.75, remesh = true) {
      const Ry = R / ry, i0 = Math.floor((p.x - R) / C), i1 = Math.ceil((p.x + R) / C), k0 = Math.floor((p.z - R) / C), k1 = Math.ceil((p.z + R) / C);
      const j0 = Math.max(1, Math.floor((p.y - Ry - YB) / C)), j1 = Math.min(NY - 1, Math.ceil((p.y + Ry - YB) / C));
      let solid = 0, hard = 0; const mined = [0, 0, 0, 0, 0];
      for (let k = k0 - 1; k <= k1 + 1; k++) for (let i = i0 - 1; i <= i1 + 1; i++) {
        const cx = Math.floor(i / CH), cz = Math.floor(k / CH), s = chunk(cx, cz), il = i - cx * CH, kl = k - cz * CH;
        for (let j = j0; j <= j1; j++) {
          const n = li(il, j, kl), dd = len3(i * C - p.x, (YB + j * C - p.y) * ry, k * C - p.z);
          if (dd < R + C * 1.5) s.u[n] = 1;
          if (dd >= R) continue;
          const old = s.d[n]; if (old <= 0) continue; if (old >= 8) { hard++; continue; }
          solid++; const w = 1 - (dd / R) * (dd / R); s.d[n] -= power * w; s.dirty = true;
          if (s.d[n] <= 0 && s.m[n]) { mined[s.m[n]]++; }
        }
      }
      if (!solid) return {solid:0, hard, mined};
      for (let cz = Math.floor((k0 - 2) / CH); cz <= Math.floor((k1 + 1) / CH); cz++) for (let cx = Math.floor((i0 - 2) / CH); cx <= Math.floor((i1 + 1) / CH); cx++) { const s = store.get(KEY(cx, cz)); if (s) { s.dirty = true; if (remesh && meshes.has(KEY(cx, cz))) meshChunk(cx, cz); } }
      if (remesh) rebuildDeco();
      return {solid, hard, mined};
    }
    // 從 o 沿 dir 找第一個岩面（最遠 maxD）
    function raycast(o, dir, maxD = 3.4) { let prev = 0;
      for (let t = 0.2; t <= maxD; t += 0.08) { const v = sample(o.x + dir.x * t, o.y + dir.y * t, o.z + dir.z * t); if (v > 0) { const tt = t - 0.08 * v / (v - prev + 1e-6); return {t:tt, p:new T.Vector3(o.x + dir.x * tt, o.y + dir.y * tt, o.z + dir.z * tt), d:v}; } prev = v; }
      return null; }
    // ---- 串流 ----
    const VR = opt.viewChunks || 4, DROP = VR + 2; let sx = 1e9, sz = 1e9;
    function stream(p, budget) {
      const pcx = Math.floor(p.x / CW), pcz = Math.floor(p.z / CW), todo = [];
      for (let b = -VR; b <= VR; b++) for (let a = -VR; a <= VR; a++) { const cx = pcx + a, cz = pcz + b, k = KEY(cx, cz), s = store.get(k); if (!meshes.has(k) || (s && s.dirty)) todo.push([a * a + b * b, cx, cz]); }
      todo.sort((u, v) => u[0] - v[0]);
      for (let n = 0; n < todo.length && n < budget; n++) meshChunk(todo[n][1], todo[n][2]);
      if (pcx !== sx || pcz !== sz) { sx = pcx; sz = pcz; for (const k of [...meshes.keys()]) { const cx = Math.floor(k / 4096) - 2048, cz = (k % 4096) - 2048; if (Math.max(Math.abs(cx - pcx), Math.abs(cz - pcz)) > DROP) drop(k); } }
      rebuildDeco();
      return todo.length;
    }
    // 重播別人（或自己上次）的挖掘紀錄：只改資料、標記要重建，不立刻建網格
    function replay(p, R, power, ry) { return carve(p, R, power, ry, false); }
    return {seed:SEED, sample, carve, replay, raycast, stream, oreProx, ORE, meshes:list, worms, HALL, RMAX, C, YB, get loaded() { return store.size; }};
  }
  root.MineWorld = {makeWorld, ORE, noise3, hash};
})(self);
