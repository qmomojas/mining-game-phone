// 礦坑世界：一整片可以挖的岩層（3D 密度場 + marching cubes），區塊串流。
// 地形：中央大廳 + 幾條往外、慢慢往下延伸的天然洞道，沿途有大洞窟；其餘都是實心岩石，玩家想挖哪就挖哪。
// 生物發光：花叢、垂藤與零星金光，挖開後才露出礦脈。
// 依賴：Grotto、THREE（全域 T）、THREE.triTable（examples/js/objects/MarchingCubes.js）。
(function (root) {
  const T = root.THREE;
  // ---- 小工具：雜湊、2D/3D 雜訊 ----
  // 整數雜湊：每個瀏覽器、伺服器算出來都一模一樣（Math.sin 在不同 JS 引擎的尾數可能不同，會讓礦脈分布對不上）
  // 同一個程序可以同時承載多個礦區，種子只屬於這一個世界。
  function noiseFor(SEEDMIX) {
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
    return {hash, noise3};
  }
  const {hash, noise3} = noiseFor(0);
  // 只用加減乘除和 sqrt（IEEE 規定要精確捨入）寫的 sin/cos/長度：每個 JS 引擎結果都一樣，礦坑形狀才會全服一致
  function dsin(x) { const TP = 6.283185307179586; x = x - Math.floor(x / TP + 0.5) * TP; const x2 = x * x;
    return x * (1 - x2 / 6 * (1 - x2 / 20 * (1 - x2 / 42 * (1 - x2 / 72 * (1 - x2 / 110 * (1 - x2 / 156)))))); }
  const dcos = x => dsin(x + 1.5707963267948966);
  const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };


  // 礦種（科幻原創命名）：1 藍晶、2 翠晶、3 熔晶、4 虹晶
  const ORE = [null,
    {name:'藍晶', hex:0x3ee8ff, hard:0.8},
    {name:'翠晶', hex:0x5dff9a, hard:1.3},
    {name:'熔晶', hex:0xffa63e, hard:1.9},
    {name:'虹晶', hex:0xff4fd8, hard:2.6}];

  // opt.seed：世界建立時伺服器隨機抽的種子（32 位元整數）。同一個種子 = 同一座礦：地形、礦脈分布完全一樣。
  function makeWorld(scene, opt = {}) {
    const SEED = (opt.seed >>> 0) || 1; const {hash, noise3} = noiseFor(Math.imul(SEED, 2654435761) | 0);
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
      // On the server only cells inside ore candidates need density.
      if (!scene) d.fill(NaN);
      else for (let k = 0; k < CH; k++) for (let i = 0; i < CH; i++) for (let j = 0; j < PY; j++) d[li(i, j, k)] = baseD((cx * CH + i) * C, YB + j * C, (cz * CH + k) * C, j);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const bl of blobsOf(cx + a, cz + b)) {
        const i0 = Math.max(0, Math.floor((bl.x - bl.rad) / C) - cx * CH), i1 = Math.min(CH - 1, Math.ceil((bl.x + bl.rad) / C) - cx * CH);
        const k0 = Math.max(0, Math.floor((bl.z - bl.rad) / C) - cz * CH), k1 = Math.min(CH - 1, Math.ceil((bl.z + bl.rad) / C) - cz * CH);
        const j0 = Math.max(1, Math.floor((bl.y - bl.rad - YB) / C)), j1 = Math.min(NY - 1, Math.ceil((bl.y + bl.rad - YB) / C));
        for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const px = (cx * CH + i) * C, py = YB + j * C, pz = (cz * CH + k) * C, n = li(i, j, k);
          if (!scene && Number.isNaN(d[n])) d[n] = baseD(px, py, pz, j);
          const ex = px - bl.x, ey = (py - bl.y) * 1.2, ez = pz - bl.z;
          if (d[n] > 0 && d[n] < 8 && Math.sqrt(ex * ex + ey * ey + ez * ez) + noise3(px * 1.3, py * 1.3, pz * 1.3) * 0.5 < bl.rad) { m[n] = bl.t; d[n] += ORE[bl.t].hard; }
        }
      }
      return {d, m, u, dirty:false};
    }
    // Keep historical hits in commit order per column. First access (including
    // density queries and neighbours of a mesh) catches up before any live hit.
    const pending = new Map();
    function chunk(cx, cz) {
      const k = KEY(cx, cz);
      if (k === lastK) return lastS;
      let s = store.get(k);
      if (!s) {
        s = genChunk(cx, cz);
        const history = pending.get(k);
        if (history) {
          for (const c of history) carveChunk(s, cx, cz, c);
          pending.delete(k);
        }
        store.set(k, s);
      }
      lastK = k; lastS = s;
      return s;
    }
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

    const FLOOR_CUT = 0.3;
    const erode = (old, dd, R, power) => old - power * (1 - (dd / R) * (dd / R));
    // The Worker uses exactly the same seeded veins and Float32 rounding.
    // Keep only ore-bearing cells in memory. A null scene never loads Three.js.
    if (!scene) {
      function deposits(cx, cz) {
        const {d, m} = genChunk(cx, cz), out = [];
        for (let n = 0; n < m.length; n++) if (m[n]) {
          out.push(cx * CH + n % CH, Math.floor(n / CH) % PY, cz * CH + Math.floor(n / (CH * PY)), d[n], m[n]);
        }
        return new Float32Array(out);
      }
      // With a tally this is a read-only quote. Only a committed log record
      // may change the cached cells. A floor strike removes ore but not rock.
      function affect(cells, [x, y, z, R, power, ry], tally) {
        for (let i = 0; i < cells.length; i += 5) {
          const old = cells[i+3], t = cells[i+4];
          if (old <= 0 || old >= 8) continue;
          const py = YB + cells[i+1] * C;
          const dd = len3(cells[i]*C - x, (py - y)*ry, cells[i+2]*C - z);
          if (dd >= R) continue;
          const next = erode(old, dd, R, power), floor = py < y - FLOOR_CUT;
          if (floor && next > 0) continue;
          if (!tally) cells[i+3] = next;
          else if ((floor ? next : Math.fround(next)) <= 0) tally[t]++;
        }
      }
      return {deposits, affect, chunkWidth:CW};
    }

    // ---- 外觀 ----
    const rockMat = Grotto.rock(), decor = Grotto.landscape(scene, worms, hash, CW);
    // Batch changed chunks once, after camera and world matrices have been updated.
    scene.onBeforeRender = (_, __, camera) => decor.refresh(camera);
    const rebuildDeco = decor.commit;
    // ---- marching cubes：一根柱子一個網格 ----
    const TRI = T.triTable, CORN = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]], EDGE = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
    const P1 = CH + 1, pd = new Float32Array(P1 * PY * P1), pm = new Uint8Array(P1 * PY * P1), pu = new Uint8Array(P1 * PY * P1), pi = (i, j, k) => i + P1 * (j + PY * k);
    const cv = new Float32Array(8), ci = new Int32Array(8), va = new T.Vector3(), vb = new T.Vector3(), vc = new T.Vector3();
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
      const key = KEY(cx, cz), D = [], lamps = decor.near((cx + .5) * CW, (cz + .5) * CW), cl = new Float32Array(pos.length), nrm = new Float32Array(pos.length);
      // 平滑法線
      const acc = new Map(), kf = q => ((pos[q] * 40) | 0) + ',' + ((pos[q + 1] * 40) | 0) + ',' + ((pos[q + 2] * 40) | 0);
      for (let q = 0; q < pos.length; q += 9) { va.fromArray(pos, q); vb.fromArray(pos, q + 3); vc.fromArray(pos, q + 6); const fn = vb.clone().sub(va).cross(vc.clone().sub(va));
        for (let v = 0; v < 3; v++) { const k2 = kf(q + v * 3); const e = acc.get(k2); if (e) e.add(fn); else acc.set(k2, fn.clone()); } }
      for (let q = 0; q < pos.length; q += 3) { const e = acc.get(kf(q)); const l = e.length() || 1; nrm[q] = e.x / l; nrm[q + 1] = e.y / l; nrm[q + 2] = e.z / l; }
      for (let q = 0; q < pos.length; q += 9) {
        va.fromArray(pos, q); vb.fromArray(pos, q + 3); vc.fromArray(pos, q + 6);
        const fn = vb.clone().sub(va).cross(vc.clone().sub(va)).normalize(), x = (va.x + vb.x + vc.x) / 3, y = (va.y + vb.y + vc.y) / 3, z = (va.z + vb.z + vc.z) / 3;
        const m = mats[q / 3] || mats[q / 3 + 1] || mats[q / 3 + 2], f = fr[q / 3] || fr[q / 3 + 1] || fr[q / 3 + 2], hq = hash(Math.floor(x * 7.3), Math.floor(z * 5.1 + y * 3.7));
        // Marching cubes normals point into solid rock. Reverse only the decoration normal.
        decor.decorate(D, cl, q, x, y, z, fn, m, f, hq, oreProx, lamps);
      }
      // Interpolate the excavation boundary and exposed ore instead of colouring whole triangles.
      for (let i = 0; i < fr.length; i++) cl[i * 3] = fr[i] ? (mats[i] ? 2 : 1) : 0;
      decor.contact(D, pos, cl);
      let me = meshes.get(key);
      if (!pos.length) { drop(key); meshes.set(key, null); return; }
      if (!me) { me = new T.Mesh(new T.BufferGeometry(), rockMat); me.receiveShadow = true; scene.add(me); meshes.set(key, me); list.push(me); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nrm, 3)); g.setAttribute('strata', new T.BufferAttribute(cl, 3));
      g.computeBoundingSphere(); me.geometry.dispose(); me.geometry = g; decor.set(key, D, me);
    }
    function drop(key) { const me = meshes.get(key); if (me) { scene.remove(me); me.geometry.dispose(); list.splice(list.indexOf(me), 1); } meshes.delete(key); decor.drop(key); }

    // ---- 挖：橢球範圍內密度減掉（平頂衰減）；回傳挖出的礦格數 ----
    function carveChunk(s, cx, cz, c, hit) {
      const {x, y, z, R, power, ry, j0, j1} = c;
      const ox = cx * CH, oz = cz * CH;
      const i0 = Math.max(c.i0, ox), i1 = Math.min(c.i1, ox + CH - 1);
      const k0 = Math.max(c.k0, oz), k1 = Math.min(c.k1, oz + CH - 1);
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const n = li(i - ox, j, k - oz), dd = len3(i * C - x, (YB + j * C - y) * ry, k * C - z);
          if (dd < R + C * 1.5) s.u[n] = 1;
          if (dd >= R) continue;
          if (YB + j * C < y - FLOOR_CUT) {   // 地面以下：岩石不挖（地面不會凹），但礦會被敲出來
            const m0 = s.m[n], old = s.d[n];
            if (m0 && old > 0 && old < 8 && erode(old, dd, R, power) <= 0) {
              s.m[n] = 0;
              if (hit) { hit.mined[m0]++; hit.solid++; }
            }
            continue;
          }
          const old = s.d[n];
          if (old <= 0) continue;
          if (old >= 8) { if (hit) hit.hard++; continue; }
          s.d[n] = erode(old, dd, R, power);
          if (hit) {
            hit.solid++;
            if (s.d[n] <= 0 && s.m[n]) hit.mined[s.m[n]]++;
          }
        }
      }
    }
    function applyCarve({x, y, z}, R, power, ry, remesh, hit) {
      // Include the one-cell margin for freshly exposed faces. Copy coordinates
      // once per record since callers may reuse a mutable Three.js vector.
      const i0 = Math.floor((x - R) / C) - 1, i1 = Math.ceil((x + R) / C) + 1;
      const k0 = Math.floor((z - R) / C) - 1, k1 = Math.ceil((z + R) / C) + 1;
      const j0 = Math.max(1, Math.floor((y - R / ry - YB) / C)), j1 = Math.min(NY - 1, Math.ceil((y + R / ry - YB) / C));
      const c = {x, y, z, R, power, ry, i0, i1, j0, j1, k0, k1};
      const cx1 = Math.floor(i1 / CH), cz1 = Math.floor(k1 / CH);
      let applied = false;
      for (let cz = Math.floor(k0 / CH); cz <= cz1; cz++) for (let cx = Math.floor(i0 / CH); cx <= cx1; cx++) {
        const key = KEY(cx, cz), s = hit ? chunk(cx, cz) : store.get(key);
        if (s) {
          carveChunk(s, cx, cz, c, hit);
          applied = true;
        } else {
          const history = pending.get(key);
          if (history) history.push(c);
          else pending.set(key, [c]);
        }
      }
      if (!applied || (hit && !hit.solid)) return;
      // Each mesh also reads the first row of its +x and +z neighbours.
      for (let cz = Math.floor((k0 - 1) / CH); cz <= cz1; cz++) for (let cx = Math.floor((i0 - 1) / CH); cx <= cx1; cx++) {
        const key = KEY(cx, cz), s = store.get(key);
        if (!s) continue;
        s.dirty = true;
        if (remesh && meshes.has(key)) meshChunk(cx, cz);
      }
      if (remesh) rebuildDeco();
    }
    function carve(p, R, power, ry = 0.75, remesh = true) {
      const hit = {solid:0, hard:0, mined:[0, 0, 0, 0, 0]};
      applyCarve(p, R, power, ry, remesh, hit);
      return hit;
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
    // 讀取已結算的歷史紀錄：未載入的區塊延後處理，不重算獎勵。
    function restore(p, R, power, ry = 0.75) { applyCarve(p, R, power, ry, false, null); }
    // 找玩家附近的礦藏（給「閃光引導」用；只讀，不改任何資料）
    function blobsNear(x, z, r) { const out = [], n = Math.ceil(r / CW) + 1, cx = Math.floor(x / CW), cz = Math.floor(z / CW);
      for (let b = -n; b <= n; b++) for (let a = -n; a <= n; a++) for (const bl of blobsOf(cx + a, cz + b)) if ((bl.x - x) * (bl.x - x) + (bl.z - z) * (bl.z - z) < r * r) out.push(bl);
      return out; }
    // 探勘只讀目前仍有密度的礦格。礦團中心可能在空氣、腳下或先前挖開的坑裡。
    function oreTarget(b, feet) {
      const r = b.rad + .25, reach = Math.ceil(r / C);
      const ii = Math.round(b.x / C), jj = Math.round((b.y - YB) / C), kk = Math.round(b.z / C);
      let count = 0, best = Infinity, point;
      for (let k = kk - reach; k <= kk + reach; k++) for (let i = ii - reach; i <= ii + reach; i++) {
        const dx = i*C - b.x, dz = k*C - b.z;
        if (dx*dx + dz*dz > r*r) continue;
        const cx = Math.floor(i / CH), cz = Math.floor(k / CH);
        const s = chunk(cx, cz);
        for (let j = Math.max(1, jj - reach); j <= Math.min(NY-1, jj + reach); j++) {
          const y = YB + j*C, dy = (y - b.y)*1.2;
          if (y < feet - .43 || y > feet + 2.85 || dx*dx + dy*dy + dz*dz > r*r) continue;
          const n = li(i - cx*CH, j, k - cz*CH);
          if (s.m[n] !== b.t || s.d[n] <= 0) continue;
          count++;
          const score = dx*dx + dz*dz + dy*dy*.3 + (y - feet - 1.2)**2*.6;
          if (score < best) { best = score; point = {x:i*C, y, z:k*C}; }
        }
      }
      return count ? {count, point} : null;
    }
    return {seed:SEED, oreTarget, sample, carve, replay, restore, raycast, stream, oreProx, blobsNear, ORE, meshes:list, worms, HALL, RMAX, C, YB, get loaded() { return store.size; }};
  }
  root.MineWorld = {makeWorld, ORE, noise3, hash};
})(globalThis);
