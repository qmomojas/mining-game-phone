// 手勢辨識：吃手機的動作感測（devicemotion），吐出「揮鎬」「鑿」等事件。
// 純函式、不碰 DOM，瀏覽器和 node 測試共用。規格見 docs/motion/。
//
// 樣本格式：{t: 毫秒, ax, ay, az: 含重力加速度 m/s², rx, ry, rz: 角速度 deg/s（alpha/beta/gamma）}
// 座標是手機本身的軸：x 往右、y 往上（螢幕頂端）、z 從螢幕朝外。
(function (root) {
  const DEF = {
    swingGyro: 280,      // 揮鎬：角速度峰值至少幾 deg/s（2026-12-19 使用者回報揮不動，從 260 調低）
    swingAcc: 10,        // 揮鎬：線性加速度峰值至少幾 m/s²（從 13 調低）
    jabAcc: 14,          // 鑿：線性加速度峰值（從 12 調低）
    jab: false,          // 鑿（往前戳）：預設關。擬真測試裡，劈之前往後舉那一下常被誤判成鑿、多挖一次；挖礦只靠劈
    jabGyroMax: 150,     // 鑿：角速度要低（直直戳出去，不是揮）
    window: 260,         // 判定窗（ms）：峰值要在這段時間內一起出現
    cooldown: 380,       // 兩次動作最短間隔（ms）
    settle: 80,          // 峰值過後要回落多久才結算（ms）；越短命中越即時
  };
  class GestureDetector {
    constructor(opt = {}) {
      this.o = Object.assign({}, DEF, opt);
      this.g = null;                 // 低通濾出來的重力向量
      this.buf = [];                 // 最近 window 內的樣本特徵
      this.last = -1e9;              // 上次觸發時間
      this.peak = null;              // 正在追蹤的峰
    }
    // 回傳 null 或 {type:'swing'|'jab'|'weak', dir:'down'|'side'|'up', strength:0..1, t}
    //
    // 2026-12-19 重寫（擬真測試發現真實劈法完全判定不到）：
    // 以前是等「加速度或角速度都冷下來」才結算，而且整段超過 650ms 就當成在晃手機丟掉。
    // 但手機一翻 100°，含重力的加速度要好一陣子才濾回來，加上劈完馬上舉回來，整段一定超過 650ms → 每一下都被丟掉。
    // 現在：揮鎬只看陀螺儀那一段（轉得夠快的那 0.1–0.4 秒），角速度一回落就結算，命中也更即時；
    // 線性加速度優先用手機給的 acceleration（不含重力），沒有才自己濾。
    push(s) {
      const o = this.o;
      if (!this.g) this.g = [s.ax, s.ay, s.az];
      const k = 0.08; for (let i = 0; i < 3; i++) this.g[i] += ([s.ax, s.ay, s.az][i] - this.g[i]) * k;
      const acc = s.lx != null ? Math.hypot(s.lx, s.ly, s.lz) : Math.hypot(s.ax - this.g[0], s.ay - this.g[1], s.az - this.g[2]);
      const gyro = Math.hypot(s.rx || 0, s.ry || 0, s.rz || 0);
      const upPrev = this.upPrev; if (s.up != null) this.upPrev = s.up;
      // ---- 揮：陀螺儀的一段 ----
      let ev = null;
      if (gyro > o.swingGyro * 0.6) {
        if (!this.seg) this.seg = {t0:s.t, gyro:0, acc:0, rx:0, ry:0, rz:0, up0:upPrev};
        const g = this.seg; g.acc = Math.max(g.acc, acc);
        if (gyro > g.gyro) { g.gyro = gyro; g.rx = s.rx || 0; g.ry = s.ry || 0; g.rz = s.rz || 0; }
      }
      const g = this.seg;
      if (g && (gyro < g.gyro * 0.45 || gyro <= o.swingGyro * 0.6)) {
        this.seg = null; this.segEnd = s.t; g.acc = Math.max(g.acc, acc);
        const dur = s.t - g.t0;
        if (dur <= 700 && s.t - this.last >= o.cooldown) {
          // 有手機姿態時：看手機頂端在這一下是往下還是往上。往上＝舉起來（準備劈），不挖也不提醒。
          // 2026-12-19 使用者回報「變成手抬起來挖礦」：從膝蓋開始時，舉起來是第一下，被當成挖、真正劈下去反而被當成收手。
          const dUp = g.up0 != null && s.up != null ? s.up - g.up0 : null;
          if (dUp != null && dUp > 0.2) { this.lastSw = null; }
          else if (g.gyro >= o.swingGyro && g.acc >= o.swingAcc) {
            const ax = Math.abs(g.rx), side = Math.max(Math.abs(g.ry), Math.abs(g.rz));
            ev = {type:'swing', dir: ax >= side ? (g.rx < 0 ? 'down' : 'up') : 'side', strength: Math.max(0.08, Math.min(1, (g.gyro - 260) / 640))};   // 力道＝揮多快：300°/s≈0.1、600≈0.5、900 以上＝1
            // 收回：劈完把手舉回來是反方向的一揮，1.5 秒內同一個主軸、方向相反 → 不算
            const axis = ax >= side ? 'x' : (Math.abs(g.ry) > Math.abs(g.rz) ? 'y' : 'z'), sign = Math.sign(g['r' + axis]);
            if (dUp != null && dUp < -0.2) { ev.dir = 'down'; this.lastSw = null; }   // 確定是往下劈：一定算
            else if (this.lastSw && s.t - this.lastSw.t < 1500 && this.lastSw.axis === axis && this.lastSw.sign !== sign) { this.lastSw = null; ev = null; }
            else this.lastSw = {t:s.t, axis, sign};
          } else if (g.gyro >= o.swingGyro * 0.6 && g.acc >= o.swingAcc * 0.65 && s.t - (this.lastSw ? this.lastSw.t : -1e9) > 1500)
            // 差一點：先記著，1.3 秒內沒接著真的劈下去才提醒（劈之前往後舉、先放到膝蓋再舉起來劈，都不要被說「再用力」）
            this.pendingWeak = {t:s.t, peakAcc:+g.acc.toFixed(1), peakGyro:Math.round(g.gyro)};
          if (ev) { ev.peakAcc = +g.acc.toFixed(1); ev.peakGyro = Math.round(g.gyro); }
        }
      }
      // ---- 鑿：轉得很少、往前一戳（加速度尖峰、角速度低） ----
      if (o.jab && !ev && !this.seg && s.t - this.last >= o.cooldown && s.t - (this.segEnd || -1e9) > 500) {   // 揮完 0.5 秒內的晃動不算鑿
        if (acc > o.jabAcc * 0.7 && gyro < o.jabGyroMax) { if (!this.jab) this.jab = {t0:s.t, acc:0, gyro:0}; this.jab.acc = Math.max(this.jab.acc, acc); this.jab.gyro = Math.max(this.jab.gyro, gyro); }
        else if (this.jab) { const j = this.jab; this.jab = null;
          if (j.acc >= o.jabAcc && j.gyro < o.jabGyroMax && s.t - j.t0 < o.window) ev = {type:'jab', dir:'forward', strength: Math.min(1, (j.acc - o.jabAcc) / 20 + 0.3), peakAcc:+j.acc.toFixed(1), peakGyro:Math.round(j.gyro)}; }
      } else this.jab = null;
      if (ev && ev.type === 'swing') this.pendingWeak = null;
      if (!ev && this.pendingWeak && !this.seg && s.t - this.pendingWeak.t > 1300) { const w = this.pendingWeak; this.pendingWeak = null; ev = {type:'weak', dir:'down', strength:0, peakAcc:w.peakAcc, peakGyro:w.peakGyro}; }
      if (ev) { ev.t = s.t; if (ev.type !== 'weak') this.last = s.t; }
      return ev;
    }
  }
  // 測試與規格卡用：產生一段合成的動作波形
  function synth(kind, t0 = 0, hz = 60, strength = 1) {
    const out = [], dt = 1000 / hz, g = [0, 9.81, 0];
    const add = (n, f) => { for (let i = 0; i < n; i++) { const t = t0 + out.length * dt, v = f(i / n); out.push(Object.assign({t, ax:g[0], ay:g[1], az:g[2], rx:0, ry:0, rz:0}, v)); } };
    add(20, () => ({}));
    if (kind === 'swing-down') add(14, u => { const b = Math.sin(u * Math.PI); return {rx:-620 * b * strength, ay:9.81 + 26 * b * strength * Math.sin(u * Math.PI * 2 + 0.3), az:18 * b * strength}; });
    if (kind === 'swing-side') add(14, u => { const b = Math.sin(u * Math.PI); return {rz:560 * b * strength, ax:24 * b * strength}; });
    if (kind === 'chop-return') {   // 使用者實拍：劈下去、底部停一下、舉回來（整套約 1.2 秒）
      add(14, u => { const b = Math.sin(u * Math.PI); return {rx:-620 * b * strength, ay:9.81 + 26 * b * strength * Math.sin(u * Math.PI * 2 + 0.3), az:18 * b * strength}; });
      add(Math.round(hz * 0.3), () => ({}));
      add(16, u => { const b = Math.sin(u * Math.PI); return {rx:480 * b * strength, ay:9.81 - 18 * b * strength, az:-14 * b * strength}; }); }
    if (kind === 'jab') add(8, u => { const b = Math.sin(u * Math.PI); return {az:-22 * b * strength, rx:40 * b}; });
    if (kind === 'wobble') add(90, u => ({rx:Math.sin(u * 40) * 120, ax:Math.sin(u * 33) * 5}));
    if (kind === 'walk') add(120, u => ({ay:9.81 + Math.sin(u * 50) * 3, rx:Math.sin(u * 50) * 40}));
    add(20, () => ({}));
    return out;
  }
  const api = {GestureDetector, synth, DEF};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Gesture = api;
})(typeof self !== 'undefined' ? self : this);
