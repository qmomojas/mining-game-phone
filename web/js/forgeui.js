// 手機輸入、計時、量精準度。成功率與錘擊結果由伺服器決定。
// Smithy 僅讀取這些數值繪圖，不參與鍛造判定。
(function (root) {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
    lerp = (a, b, t) => a + (b - a) * t;
  // 鎬頭的輪廓（單位：0–1），切割時沿著它走一圈
  const PROFILE = (() => {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const u = i / 40,
        a = lerp(-2.6, -0.55, u);
      pts.push([0.5 + Math.cos(a) * 0.42, 0.78 + Math.sin(a) * 0.42]);
    } // 上緣弧
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      pts.push([lerp(0.5 + Math.cos(-0.55) * 0.42, 0.62, u), lerp(0.78 + Math.sin(-0.55) * 0.42, 0.62, u)]);
    } // 右尖回來
    for (let i = 0; i <= 30; i++) {
      const u = i / 30,
        a = lerp(-0.62, -2.52, u);
      pts.push([0.5 + Math.cos(a) * 0.24, 0.78 + Math.sin(a) * 0.24]);
    } // 下緣弧
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      pts.push([
        lerp(0.5 + Math.cos(-2.52) * 0.24, 0.5 + Math.cos(-2.6) * 0.42, u),
        lerp(0.78 + Math.sin(-2.52) * 0.24, 0.78 + Math.sin(-2.6) * 0.42, u),
      ]);
    }
    // 每點的累積長度和法線
    let L = 0;
    const out = pts.map((p, i) => {
      if (i) L += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
      return { x: p[0], y: p[1], s: L };
    });
    out.forEach((p, i) => {
      const a = out[Math.max(0, i - 1)],
        b = out[Math.min(out.length - 1, i + 1)],
        dx = b.x - a.x,
        dy = b.y - a.y,
        l = Math.hypot(dx, dy) || 1;
      p.nx = dy / l;
      p.ny = -dx / l;
    });
    out.L = L;
    return out;
  })();
  function at(s) {
    const P = PROFILE;
    s = clamp(s, 0, P.L);
    let i = 1;
    while (i < P.length - 1 && P[i].s < s) i++;
    const a = P[i - 1],
      b = P[i],
      t = (s - a.s) / (b.s - a.s || 1);
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), nx: lerp(a.nx, b.nx, t), ny: lerp(a.ny, b.ny, t) };
  }

  function make(cv, renderer) {
    let st = null,
      view = null;
    function begin(step, info = {}) {
      const previous = st;
      st = { step, t: 0, info, done: false };
      if (step === 'cut')
        Object.assign(st, { dur: 11, dev: 0, devSum: 0, n: 0, notch: 0, trail: [], jit: 0, jv: 0 });
      if (step === 'edge')
        Object.assign(st, {
          dur: 24,
          seg: new Array(12).fill(0),
          heat: 0,
          cracks: 0,
          over: false,
          pos: 0.5,
          press: 0,
        });
      if (step === 'hammer')
        Object.assign(st, {
          phase: 0,
          period: 1.25,
          last: null,
          q: info.q || 0,
          fail: info.fail,
          cost: info.cost,
          glow: 0,
          shake: 0,
          wait: false,
        });
      if (step === 'quench') Object.assign(st, { dur: 7, still: 0, steam: 0 });
      if (!view && root.THREE && root.Smithy) view = root.Smithy.make(cv, renderer, PROFILE, at);
      if (view) view.begin(st, previous);
      cv.classList.add('on');
    }
    function close() {
      st = null;
      cv.classList.remove('on');
    }
    // 輸入：rel＝相對這一步開始時的手機轉動 {yaw, pitch, roll}（弧度，手機座標）；gesture＝手勢事件
    let rel = { yaw: 0, pitch: 0, roll: 0 },
      wobble = 0;
    function input(r) {
      if (r.rel) {
        const w =
          Math.abs(r.rel.yaw - rel.yaw) + Math.abs(r.rel.pitch - rel.pitch) + Math.abs(r.rel.roll - rel.roll);
        wobble = wobble * 0.8 + w;
        rel = r.rel;
      }
      if (r.gesture && st && st.step === 'hammer' && !st.wait) {
        const ph = st.phase,
          timing = 1 - clamp(Math.min(ph, 1 - ph) / 0.22, 0, 1),
          s = r.gesture.s ?? 0.7,
          force = 1 - clamp(Math.abs(s - 0.65) / 0.45, 0, 1);
        const prec = +(0.15 + 0.85 * (0.7 * timing + 0.3 * force)).toFixed(2);
        st.wait = true;
        st.lastPrec = prec;
        if (view) view.hit();
        return { step: 'hammer', prec, timing, force };
      }
      return null;
    }
    function result(r) {
      if (!st) return;
      if (r.boom) {
        st.boom = 1;
        st.wait = false;
      } else if (r.ok) {
        st.q = r.q;
        st.fail = r.next;
        st.cost = r.cost;
        st.glow = 1;
        st.wait = false;
        st.attr = r.attrName;
      } else st.wait = false;
    }

    function frame(dt) {
      if (!st) return null;
      st.t += dt;
      let ev = null;
      if (st.step === 'cut') {
        const prog = clamp(st.t / st.dur, 0, 1),
          s = prog * PROFILE.L,
          p = at(s);
        st.jv += (Math.random() - 0.5) * 0.35 * dt;
        st.jv *= 0.96;
        st.jit = clamp(st.jit + st.jv, -0.03, 0.03); // 砂輪抖動
        st.dev = clamp(-rel.roll * 0.12 + st.jit, -0.09, 0.09); // 往右傾＝往外
        const cx = p.x + p.nx * st.dev,
          cy = p.y + p.ny * st.dev;
        st.trail.push([cx, cy, st.dev]);
        if (st.t < st.dur) {
          st.devSum += Math.abs(st.dev);
          st.n++;
          if (st.dev < -0.035) st.notch += dt;
        }
        const acc = st.n ? clamp(1 - st.devSum / st.n / 0.07, 0, 1) : 1;
        if (st.t >= st.dur && !st.done) {
          st.done = true;
          ev = { step: 'cut', acc: +acc.toFixed(3), notch: st.notch > 0.25 };
        }
      } else if (st.step === 'edge') {
        st.pos = clamp(0.5 - rel.yaw * 1.1, 0, 1);
        st.press = clamp(-rel.pitch / 0.5, 0, 1);
        const i = Math.min(11, Math.floor(st.pos * 12));
        if (st.press > 0.05 && st.t < st.dur) {
          st.seg[i] = Math.min(1.8, st.seg[i] + st.press * dt * 0.9);
        }
        st.heat = clamp(st.heat + (st.press * 0.55 - 0.32) * dt, 0, 1.2);
        if (st.heat >= 1 && !st.over) {
          st.over = true;
          st.cracks++;
        }
        if (st.heat < 0.7) st.over = false;
        const cov = st.seg.reduce((a, v) => a + Math.min(1, v), 0) / 12,
          overg = st.seg.filter((v) => v > 1.4).length / 12;
        const acc = clamp(cov - overg * 0.5 - st.cracks * 0.08, 0, 1);
        if ((cov >= 0.999 || st.t >= st.dur) && !st.done) {
          st.done = true;
          ev = { step: 'edge', acc: +acc.toFixed(3), cracks: st.cracks };
        }
      } else if (st.step === 'hammer') {
        st.shake *= 0.85;
        if (!st.boom && st.glow > 0) st.glow -= dt;
        if (!st.wait && !st.boom) st.phase = (st.phase + dt / st.period) % 1;
        if (st.boom) st.boom += dt;
      } else if (st.step === 'quench') {
        const down = rel.pitch < -0.9 || Math.abs(rel.roll) > 2.2,
          steady = wobble < 0.06;
        st.still = down && steady ? st.still + dt : Math.max(0, st.still - dt * 2);
        if (st.still >= 1 && !st.done) {
          st.done = true;
          ev = { step: 'quench', ok: true };
        }
        if (st.t > 12 && !st.done) {
          st.done = true;
          ev = { step: 'quench', ok: true, late: true };
        } // 怎麼樣都插不進去：還是讓它完成，不卡關
      }
      if (view) view.frame(st, dt, rel, wobble);
      return ev;
    }
    function render() {
      if (st && view) view.render();
    }
    return {
      begin,
      close,
      input,
      result,
      frame,
      render,
      get trace() {
        return st && view && view.trace;
      },
      get step() {
        return st && st.step;
      },
      get state() {
        return st;
      },
    };
  }
  root.ForgeUI = { make, PROFILE };
})(typeof self !== 'undefined' ? self : this);
