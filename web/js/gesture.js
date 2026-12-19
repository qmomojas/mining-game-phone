// 手勢辨識：吃手機的動作感測（devicemotion），吐出「揮鎬」「鑿」等事件。
// 純函式、不碰 DOM，瀏覽器和 node 測試共用。規格見 docs/motion/。
//
// 樣本格式：{t: 毫秒, ax, ay, az: 含重力加速度 m/s², rx, ry, rz: 角速度 deg/s（alpha/beta/gamma）}
// 座標是手機本身的軸：x 往右、y 往上（螢幕頂端）、z 從螢幕朝外。
(function (root) {
  const DEF = {
    swingGyro: 170,      // 揮鎬：角速度峰值至少幾 deg/s（2026-12-19 使用者回報揮不動，從 260 調低）
    swingAcc: 8,         // 揮鎬：線性加速度峰值至少幾 m/s²（從 13 調低）
    jabAcc: 9,           // 鑿：線性加速度峰值（從 12 調低）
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
    // 回傳 null 或 {type:'swing'|'jab', dir:'down'|'side'|'up', strength:0..1, t}
    push(s) {
      const o = this.o;
      if (!this.g) this.g = [s.ax, s.ay, s.az];
      const k = 0.08; for (let i = 0; i < 3; i++) this.g[i] += ([s.ax, s.ay, s.az][i] - this.g[i]) * k;
      const lx = s.ax - this.g[0], ly = s.ay - this.g[1], lz = s.az - this.g[2];
      const acc = Math.hypot(lx, ly, lz), gyro = Math.hypot(s.rx || 0, s.ry || 0, s.rz || 0);
      this.buf.push({t:s.t, acc, gyro, rx:s.rx || 0, ry:s.ry || 0, rz:s.rz || 0});
      while (this.buf.length && s.t - this.buf[0].t > o.window) this.buf.shift();
      if (s.t - this.last < o.cooldown) { this.peak = null; return null; }
      // 追蹤峰值：加速度或角速度超過門檻就開始記錄這一下的最大值
      const hot = acc > o.jabAcc * 0.7 || gyro > o.swingGyro * 0.7;
      if (hot) {
        if (!this.peak) this.peak = {t0:s.t, acc:0, gyro:0, rx:0, ry:0, rz:0, tEnd:s.t};
        const p = this.peak; p.tEnd = s.t;
        if (acc > p.acc) p.acc = acc;
        if (gyro > p.gyro) { p.gyro = gyro; p.rx = s.rx || 0; p.ry = s.ry || 0; p.rz = s.rz || 0; }
        return null;
      }
      // 冷下來了：峰值過後 settle ms 才結算，避免同一下被切成兩下
      const p = this.peak; if (!p || s.t - p.tEnd < o.settle) return null;
      this.peak = null;
      if (p.tEnd - p.t0 > o.window * 2.5) return null;         // 太長：是在晃手機，不是一個動作
      let ev = null;
      if (p.gyro >= o.swingGyro && p.acc >= o.swingAcc) {
        // 主要轉軸：繞 x 軸（beta，手機上下翻）= 往下劈；繞 y/z 軸 = 橫揮
        const ax = Math.abs(p.rx), side = Math.max(Math.abs(p.ry), Math.abs(p.rz));
        ev = {type:'swing', dir: ax >= side ? (p.rx < 0 ? 'down' : 'up') : 'side', strength: Math.min(1, (p.acc - o.swingAcc) / 30 + (p.gyro - o.swingGyro) / 900 + 0.35)};
      } else if (p.acc >= o.jabAcc && p.gyro < o.jabGyroMax) {
        ev = {type:'jab', dir:'forward', strength: Math.min(1, (p.acc - o.jabAcc) / 20 + 0.3)};
      }
      // 差一點：有揮的樣子但力道不夠，回報 weak，讓玩家知道要更用力（不會挖）
      else if (p.gyro >= o.swingGyro * 0.6 && p.acc >= o.swingAcc * 0.65) ev = {type:'weak', dir:'down', strength:0};
      // 收回：劈下去之後把手舉回來，是反方向的一揮。使用者實拍是坐著從頭旁邊劈到膝蓋、立刻舉回，
      // 舉回那下不能再算一次挖。條件：上一下揮完 900ms 內、同一個主軸、方向相反 → 忽略。
      if (ev && ev.type === 'swing') {
        const axis = Math.abs(p.rx) >= Math.max(Math.abs(p.ry), Math.abs(p.rz)) ? 'x' : (Math.abs(p.ry) > Math.abs(p.rz) ? 'y' : 'z'), sign = Math.sign(p['r' + axis]);
        if (this.lastSw && s.t - this.lastSw.t < 900 && this.lastSw.axis === axis && this.lastSw.sign !== sign) { this.lastSw = null; return null; }
        this.lastSw = {t:s.t, axis, sign};
      }
      if (ev) { ev.t = s.t; ev.peakAcc = +p.acc.toFixed(1); ev.peakGyro = Math.round(p.gyro); if (ev.type !== 'weak') this.last = s.t; }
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
