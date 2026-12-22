// 鍛造坊的大螢幕畫面（2D 疊層）：切割輪廓、開刃研磨、錘擊、淬火。
// 手機姿態（相對於這一步開始時）和手勢由 game.js 餵進來；這裡只量「做得多準」，成敗與屬性由伺服器擲骰（worker/game.js）。
// 畫面是功能版，正式的 3D 鍛造坊由 3D 美術（Codex）照 docs/art-style/forge-brief.md 做了再換上。
(function (root) {
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  const hints = {
    pc:['左右微移滑鼠或輕按 A / D', '按住左鍵或 W，左右掃過刀刃，放開散熱', '光圈合攏時點擊或按空白鍵，也可直接淬火', '按住左鍵或空白鍵一秒'],
    touch:['左右輕拖修正', '按住左右拖曳磨刃，放開降溫', '光圈合攏時輕點，或直接淬火', '按住畫面一秒淬火'],
    stick:['搖桿左右輕推修正', '搖桿向上推，左右掃過刀刃，放開散熱', '光圈合攏時按錘擊，也可直接淬火', '按住入水一秒，讓刀身冷卻'],
    gyro:['左右微傾手機', '向前壓，左右掃過刀刃，抬起散熱', '光圈合攏時小幅揮動，或直接淬火', '手機頂端朝下，拿穩一秒'],
  };
  // 鎬頭的輪廓（單位：0–1），切割時沿著它走一圈
  const PROFILE = (() => { const pts = [];
    for (let i = 0; i <= 40; i++) { const u = i / 40, a = lerp(-2.6, -0.55, u); pts.push([0.5 + Math.cos(a) * 0.42, 0.78 + Math.sin(a) * 0.42]); }      // 上緣弧
    for (let i = 0; i <= 14; i++) { const u = i / 14; pts.push([lerp(0.5 + Math.cos(-0.55) * 0.42, 0.62, u), lerp(0.78 + Math.sin(-0.55) * 0.42, 0.62, u)]); }  // 右尖回來
    for (let i = 0; i <= 30; i++) { const u = i / 30, a = lerp(-0.62, -2.52, u); pts.push([0.5 + Math.cos(a) * 0.24, 0.78 + Math.sin(a) * 0.24]); }    // 下緣弧
    for (let i = 0; i <= 14; i++) { const u = i / 14; pts.push([lerp(0.5 + Math.cos(-2.52) * 0.24, 0.5 + Math.cos(-2.6) * 0.42, u), lerp(0.78 + Math.sin(-2.52) * 0.24, 0.78 + Math.sin(-2.6) * 0.42, u)]); }
    // 每點的累積長度和法線
    let L = 0; const out = pts.map((p, i) => { if (i) L += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]); return {x:p[0], y:p[1], s:L}; });
    out.forEach((p, i) => { const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; p.nx = dy / l; p.ny = -dx / l; });
    out.L = L; return out; })();
  function at(s) { const P = PROFILE; s = clamp(s, 0, P.L); let i = 1; while (i < P.length - 1 && P[i].s < s) i++; const a = P[i - 1], b = P[i], t = (s - a.s) / ((b.s - a.s) || 1);
    return {x:lerp(a.x, b.x, t), y:lerp(a.y, b.y, t), nx:lerp(a.nx, b.nx, t), ny:lerp(a.ny, b.ny, t)}; }

  function make(cv) {
    const g = cv.getContext('2d'); let W = 0, H = 0, st = null, fx = [];
    const resize = () => { W = cv.width = innerWidth * devicePixelRatio; H = cv.height = innerHeight * devicePixelRatio; };
    addEventListener('resize', resize); resize();
    const S = () => Math.min(W, H) * 0.62, OX = () => W / 2 - S() / 2, OY = () => H / 2 - S() * 0.52;
    const P = (x, y) => [OX() + x * S(), OY() + y * S()];

    function begin(step, info = {}) {
      const quick = info.pace === 'quick';
      st = { step, t: 0, info, quick, done: false };
      if (step === 'cut')
        Object.assign(st, {
          dur: quick ? 5 : 11, dev: 0, devSum: 0, n: 0, notch: 0, trail: [], jit: 0, jv: 0,
          drift: quick ? Math.random() * Math.PI * 2 : 0,
        });
      if (step === 'edge')
        Object.assign(st, {
          dur: quick ? 7 : 24,
          seg: new Array(12).fill(0),
          heat: 0,
          cracks: 0,
          over: false,
          pos: 0.5,
          press: 0,
        });
      if (step === 'hammer') Object.assign(st, {phase:0, period:1.25, last:null, q:info.q || 0, fail:info.fail, cost:info.cost, glow:0, shake:0, wait:false});
      if (step === 'quench') Object.assign(st, {dur:7, still:0, steam:0});
      cv.classList.add('on');
    }
    function close() { st = null; cv.classList.remove('on'); }
    // 輸入：rel＝相對這一步開始時的手機轉動 {yaw, pitch, roll}（弧度，手機座標）；gesture＝手勢事件
    let rel = {yaw:0, pitch:0, roll:0}, wobble = 0;
    function input(r) { if (r.rel) { const w = Math.abs(r.rel.yaw - rel.yaw) + Math.abs(r.rel.pitch - rel.pitch) + Math.abs(r.rel.roll - rel.roll); wobble = wobble * 0.8 + w; rel = r.rel; }
      if (r.gesture && st && st.step === 'hammer' && !st.wait && !st.boom) { const ph = st.phase, timing = 1 - clamp(Math.min(ph, 1 - ph) / 0.22, 0, 1), s = r.gesture.s ?? 0.7, force = 1 - clamp(Math.abs(s - 0.65) / 0.45, 0, 1);
        const prec = +(0.15 + 0.85 * (0.7 * timing + 0.3 * force)).toFixed(2); st.wait = true; st.lastPrec = prec; return {step:'hammer', prec, timing, force}; }
      return null; }
    function result(r) {   // 伺服器回來的鍛造結果（錘擊成功、爆炸）
      if (!st) return;
      if (r.boom) { st.boom = 1; st.wait = false; for (let i = 0; i < 90; i++) fx.push({x:0.5, y:0.62, vx:(Math.random() - 0.5) * 2.4, vy:(Math.random() - 0.9) * 2, life:1 + Math.random(), c:i % 3 ? '#ffb347' : '#ffffff'}); }
      else if (r.ok) { st.q = r.q; st.fail = r.next; st.cost = r.cost; st.glow = 1; st.wait = false; st.attr = r.attrName; for (let i = 0; i < 26; i++) fx.push({x:0.5, y:0.62, vx:(Math.random() - 0.5) * 1.4, vy:-Math.random() * 1.4, life:0.6 + Math.random() * 0.4, c:'#ffe7a8'}); }
      else st.wait = false;
    }

    function frame(dt) {
      if (!st) return null; st.t += dt; let ev = null;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
      // 背景：昏暗的鍛造坊、爐火光
      const bg = g.createRadialGradient(W / 2, H * 0.75, 10, W / 2, H * 0.6, Math.max(W, H) * 0.8); bg.addColorStop(0, 'rgba(120,52,18,.92)'); bg.addColorStop(0.5, 'rgba(28,16,12,.95)'); bg.addColorStop(1, 'rgba(6,6,10,.97)');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      const u = S() / 400; g.lineCap = 'round'; g.lineJoin = 'round';
      const title = (a, b) => { g.fillStyle = '#ffe2b0'; g.font = `700 ${28 * u}px system-ui`; g.textAlign = 'center'; g.fillText(a, W / 2, OY() - 30 * u); g.font = `${15 * u}px system-ui`; g.fillStyle = '#d8c3a0'; g.fillText(b, W / 2, OY() - 8 * u); };
      const bar = (y, v, c, label) => { const x = W / 2 - 160 * u, w = 320 * u; g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x, y, w, 10 * u); g.fillStyle = c; g.fillRect(x, y, w * clamp(v, 0, 1), 10 * u); g.fillStyle = '#e9dcc4'; g.font = `${13 * u}px system-ui`; g.textAlign = 'left'; g.fillText(label, x, y - 5 * u); };
      const blank = (alpha = 1) => { g.save(); g.globalAlpha = alpha; g.beginPath(); PROFILE.forEach((p, i) => { const [x, y] = P(p.x, p.y); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath();
        const gr = g.createLinearGradient(0, OY(), 0, OY() + S()); gr.addColorStop(0, '#9aa3ab'); gr.addColorStop(1, '#4b5157'); g.fillStyle = gr; g.fill(); g.restore(); };

      const tip = hints[root.document?.body?.dataset?.controls] || hints.gyro;
      const remaining = st.dur && Math.ceil(Math.max(0, st.dur - st.t));
      if (st.step === 'cut') {
        // 鋼胚是一大塊方板，沿著輪廓切。手機像方向盤：左右傾斜＝刀往外／往裡偏。砂輪會抖，很難切到完美。
        const [x0, y0] = P(0.05, 0.3), [x1, y1] = P(0.95, 1.0); g.fillStyle = '#5b6168'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
        g.setLineDash([8 * u, 8 * u]); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 2 * u; g.beginPath(); PROFILE.forEach((p, i) => { const [x, y] = P(p.x, p.y); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); g.setLineDash([]);
        const prog = clamp(st.t / st.dur, 0, 1), s = prog * PROFILE.L, p = at(s);
        if (st.quick) {
          // 每次切割只抽一次起始相位。兩段平滑偏移讓玩家能預判和修正，避免低幀率時砂輪亂跳。
          st.jit = 0.027 * Math.sin(st.t * 2.4 + st.drift) + 0.006 * Math.sin(st.t * 5.2);
          st.dev = clamp(st.jit - rel.roll * 0.068, -0.09, 0.09);
        } else {
          st.jv += (Math.random() - 0.5) * 0.35 * dt;
          st.jv *= 0.96;
          st.jit = clamp(st.jit + st.jv, -0.03, 0.03);
          st.dev = clamp(-rel.roll * 0.12 + st.jit, -0.09, 0.09);
        }
        const direction = Math.abs(st.dev) < 0.014 ? '沿線切割' : st.dev > 0 ? '← 往左微調' : '往右微調 →';
        title('切割輪廓　' + remaining + 's', tip[0] + '　' + direction);
        const cx = p.x + p.nx * st.dev, cy = p.y + p.ny * st.dev; st.trail.push([cx, cy, st.dev]);
        if (st.t < st.dur) { st.devSum += Math.abs(st.dev); st.n++; if (st.dev < -0.035) st.notch += dt; }
        g.lineWidth = 3 * u; for (let i = 1; i < st.trail.length; i++) { const a = st.trail[i - 1], b = st.trail[i], bad = Math.abs(b[2]) > 0.035; g.strokeStyle = bad ? (b[2] < 0 ? '#ff5a3c' : '#ffb347') : '#fff3cf'; const [ax, ay] = P(a[0], a[1]), [bx, by] = P(b[0], b[1]); g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke(); }
        const [sx, sy] = P(cx, cy); for (let i = 0; i < 4; i++) fx.push({x:cx, y:cy, vx:(Math.random() - 0.3) * 1.2, vy:(Math.random() - 0.8) * 1.2, life:0.25 + Math.random() * 0.3, c:'#ffcf6b'});
        g.fillStyle = '#fff'; g.beginPath(); g.arc(sx, sy, 6 * u, 0, TAU); g.fill();
        const acc = st.n ? clamp(1 - st.devSum / st.n / 0.07, 0, 1) : 1;
        bar(OY() + S() * 1.05, acc, '#ffd678', `精準度 ${Math.round(acc * 100)}%${st.notch > 0.25 ? '・切太深，缺了一塊' : ''}`);
        if (st.t >= st.dur && !st.done) { st.done = true; ev = {step:'cut', acc:+acc.toFixed(3), notch:st.notch > 0.25}; }
      }
      else if (st.step === 'edge') {
        // 開刃：手機左右轉＝砂輪在刀刃上的位置；手機頂端往前壓＝壓力。壓越大磨越快、也越燙，過熱會裂。
        title('開刃研磨　' + remaining + 's', tip[1]);
        blank();
        // 純觸控搖桿共用半徑，斜推也要能同時抵達刃尖和磨出火花。
        st.pos = clamp(0.5 - rel.yaw * (st.quick ? 1.5 : 1.1), 0, 1);
        st.press = clamp(-rel.pitch / (st.quick ? 0.36 : 0.5), 0, 1);
        const i = Math.min(11, Math.floor(st.pos * 12));
        if (st.press > 0.05 && st.t < st.dur) {
          // 快速模式每段約 0.29 秒磨完。兩次 2 秒的掃磨，中間抬起 1 秒散熱。
          st.seg[i] = Math.min(1.8, st.seg[i] + st.press * dt * (st.quick ? 3.4 : 0.9));
        }
        const warming = st.quick ? st.press * 0.85 - 0.5 : st.press * 0.55 - 0.32;
        st.heat = clamp(st.heat + warming * dt, 0, 1.2);
        if (st.heat >= 1 && !st.over) { st.over = true; st.cracks++; for (let k = 0; k < 20; k++) fx.push({x:0.5, y:0.6, vx:(Math.random() - 0.5) * 1.5, vy:-Math.random(), life:0.5, c:'#ff5a3c'}); }
        if (st.heat < 0.7) st.over = false;
        for (let k = 0; k < 12; k++) { const p = at(PROFILE.L * (0.02 + k / 12 * 0.42)), [x, y] = P(p.x, p.y), v = st.seg[k];
          g.strokeStyle = v > 1.4 ? '#ff7a4a' : v >= 1 ? '#f4fbff' : `rgba(220,235,245,${0.15 + v * 0.6})`; g.lineWidth = 7 * u; g.beginPath(); g.arc(x, y, 3 * u, 0, TAU); g.stroke(); }
        const pp = at(PROFILE.L * (0.02 + st.pos * 0.42)), [gx, gy] = P(pp.x, pp.y);
        g.fillStyle = `rgba(255,${200 - st.heat * 150},${120 - st.heat * 100},.9)`; g.beginPath(); g.arc(gx, gy, (10 + st.press * 10) * u, 0, TAU); g.fill();
        if (st.press > 0.1) for (let k = 0; k < 3; k++) fx.push({x:pp.x, y:pp.y, vx:(Math.random() - 0.5) * 1.6, vy:-Math.random() * 1.2, life:0.3, c:'#ffd27a'});
        const cov = st.seg.reduce((a, v) => a + Math.min(1, v), 0) / 12, overg = st.seg.filter(v => v > 1.4).length / 12;
        const acc = clamp(cov - overg * 0.5 - st.cracks * 0.08, 0, 1);
        bar(OY() + S() * 1.0, cov, '#cfe8ff', `研磨完成度 ${Math.round(cov * 100)}%${overg ? `・磨太薄 ${Math.round(overg * 12)} 段` : ''}`);
        bar(OY() + S() * 1.1, st.heat, st.heat > 0.8 ? '#ff5a3c' : '#ffb347', `溫度${st.heat > 0.8 ? '・暫停研磨，等刀刃降溫' : ''}${st.cracks ? `・裂痕 ${st.cracks}` : ''}`);
        if ((cov >= 0.999 || st.t >= st.dur) && !st.done) { st.done = true; ev = {step:'edge', acc:+acc.toFixed(3), cracks:st.cracks}; }
      }
      else if (st.step === 'hammer') {
        // 錘擊：光圈縮到刀身上的那一刻劈下去（像揮鎬一樣），準不準、力道對不對會降低爆炸率
        title(`錘擊附魔　+${st.q}`, st.wait ? '等待錘擊結果…' : tip[2]);
        const sh = (st.shake *= 0.85) * 10 * u; g.save(); g.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
        const [ax, ay] = P(0.5, 0.95); g.fillStyle = '#2b2b30'; g.fillRect(ax - S() * 0.4, ay, S() * 0.8, S() * 0.12); g.fillRect(ax - S() * 0.25, ay + S() * 0.12, S() * 0.5, S() * 0.18);
        if (!st.boom) { blank(); if (st.glow > 0) { st.glow -= dt; g.save(); g.globalAlpha = clamp(st.glow, 0, 1) * 0.8; g.shadowColor = '#ffd678'; g.shadowBlur = 40 * u; blank(); g.restore(); } }
        if (!st.wait && !st.boom) { st.phase = (st.phase + dt / st.period) % 1; const opening = st.phase < 0.12 ? st.phase :
            st.phase < 0.28 ? lerp(0.12, 1, (st.phase - 0.12) / 0.16) : (1 - st.phase) / 0.72;
          const r = lerp(26, 170, opening) * u, [cx, cy] = P(0.5, 0.62), near = Math.min(st.phase, 1 - st.phase) < 0.12;
          g.strokeStyle = near ? '#ffe9a8' : 'rgba(255,233,168,.55)'; g.lineWidth = (near ? 5 : 3) * u; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(cx, cy, 26 * u, 0, TAU); g.stroke(); }
        g.restore();
        g.textAlign = 'center'; g.font = `${15 * u}px system-ui`; g.fillStyle = '#f1dcb8';
        if (st.fail != null) g.fillText(`下一錘爆炸機率約 ${Math.round(st.fail * 100)}%${st.cost ? `・花費 ${st.cost.gold} 金幣＋${st.cost.ore} 顆礦` : ''}`, W / 2, OY() + S() * 1.2);
        if (st.attr) g.fillText(`上一錘：${st.attr} +1`, W / 2, OY() + S() * 1.27);
        if (st.boom) { st.boom += dt; g.fillStyle = `rgba(255,240,210,${Math.max(0, 0.9 - st.boom)})`; g.fillRect(0, 0, W, H); g.fillStyle = '#ff7a4a'; g.font = `900 ${64 * u}px system-ui`; g.fillText('爆炸了', W / 2, H / 2); }
      }
      else if (st.step === 'quench') {
        // 淬火：手機頂端朝下快速插進水裡，然後拿穩不動
        title('淬火定型', tip[3]);
        const [bx, by] = P(0.5, 0.95); g.fillStyle = '#1c2a33'; g.fillRect(bx - S() * 0.3, by - S() * 0.2, S() * 0.6, S() * 0.35); g.fillStyle = '#3d6b80'; g.fillRect(bx - S() * 0.28, by - S() * 0.18, S() * 0.56, S() * 0.05);
        const down = rel.pitch < -0.9 || Math.abs(rel.roll) > 2.2;
        // 入水動作本身不算晃動，按住一秒就能完成；入水後仍需拿穩。
        if (st.quick && down && !st.dipped) wobble = 0;
        st.dipped = down;
        const steady = wobble < 0.06;
        st.still = down && steady ? st.still + dt : Math.max(0, st.still - dt * 2);
        g.save(); g.translate(0, down ? S() * 0.35 : 0); blank(); g.restore();
        if (down) for (let k = 0; k < 3; k++) fx.push({x:0.5 + (Math.random() - 0.5) * 0.4, y:0.85, vx:(Math.random() - 0.5) * 0.3, vy:-0.6 - Math.random() * 0.5, life:1, c:'rgba(230,240,255,.5)'});
        bar(OY() + S() * 1.15, st.still / 1, '#9fd8ff', down ? (steady ? '拿穩…' : '別晃') : '等待入水');
        if (st.still >= 1 && !st.done) { st.done = true; ev = {step:'quench', ok:true}; }
        if (st.t > 12 && !st.done) { st.done = true; ev = {step:'quench', ok:true, late:true}; }   // 怎麼樣都插不進去：還是讓它完成，不卡關
      }
      // 火花、碎片
      fx = fx.filter(f => (f.life -= dt) > 0); for (const f of fx) { f.x += f.vx * dt * 0.3; f.y += f.vy * dt * 0.3; f.vy += dt * 1.6; const [x, y] = P(f.x, f.y); g.fillStyle = f.c; g.globalAlpha = clamp(f.life * 2, 0, 1); g.fillRect(x, y, 3 * u, 3 * u); } g.globalAlpha = 1;
      if (fx.length > 600) fx.splice(0, fx.length - 600);
      return ev;
    }
    return {begin, close, input, result, frame, get step() { return st && st.step; }, get state() { return st; }};
  }
  root.ForgeUI = {make, PROFILE};
})(typeof self !== 'undefined' ? self : this);
