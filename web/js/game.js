// 電腦螢幕端：第一人稱礦坑。手機是礦鎬（WebSocket 收手勢），也可以用鍵盤滑鼠玩。
(() => {
  const T = THREE, $ = id => document.getElementById(id);
  // Safari 私密瀏覽或禁止網站儲存時仍可玩本次連線。
  function storage(type) {
    return {
      getItem(key) { try { return window[type].getItem(key); } catch { return null; } },
      setItem(key, value) { try { window[type].setItem(key, value); return true; } catch { return false; } }
    };
  }
  const local = storage('localStorage'), tab = storage('sessionStorage');
  // ---- 畫面 ----
  let renderer;
  try { renderer = new T.WebGLRenderer({canvas:$('c'), antialias:false, powerPreference:'high-performance'}); }
  catch (e) {   // 沒有 3D 加速（WebGL）就玩不了：講清楚，不要留一個空白畫面
    document.documentElement.classList.remove('arriving');
    document.querySelector('#pair .card').innerHTML = '<div class="brand">脈衝鎬</div><p style="color:#e8f6ff;font-size:16px;line-height:1.7">這台電腦的瀏覽器沒有開啟 3D 加速（WebGL），遊戲畫面跑不起來。<br>請改用最新版的 Chrome、Edge 或 Safari，並在瀏覽器設定裡打開「使用硬體加速」。</p>';
    return;
  }
  // Keep the overlay at CSS resolution. Limit WebGL pixel cost on high-DPI and 4K displays.
  const quality = new URLSearchParams(location.search).get('quality');
  const fixedQuality = quality === 'lite' || quality === 'high';
  let pixels = quality === 'lite' ? 1280 * 720 : 1920 * 1080;
  let sampleAt = 0, frameCount = 0, fastWindows = 0, measuring = false;
  function sizeCanvas() {
    const w = $('c').clientWidth || innerWidth, h = $('c').clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1, Math.sqrt(pixels / (w * h))));
    renderer.setSize(w, h, false);
  }
  // 自動畫質只調整 3D 畫布，字體、手勢及世界取樣維持原樣。連續順暢才升級。
  function adaptResolution(now) {
    if (fixedQuality || measuring || fixedT !== null || document.hidden || !sampleAt || now - sampleAt > 3000) {
      sampleAt = now; frameCount = fastWindows = 0; return;
    }
    frameCount++;
    if (now - sampleAt < 1400) return;
    const fps = frameCount * 1000 / (now - sampleAt);
    fastWindows = fps > 57 ? fastWindows + 1 : 0;
    frameCount = 0; sampleAt = now;
    const area = $('c').clientWidth * $('c').clientHeight;
    const before = Math.min(pixels, area);
    if (fps < 46 && before > 960 * 540) pixels = Math.max(960 * 540, Math.round(before * .72));
    if (fastWindows >= 5 && pixels < area) {
      pixels = Math.min(1920 * 1080, Math.ceil(pixels * 1.21));
      fastWindows = 0;
    }
    if (before !== Math.min(pixels, area)) sizeCanvas();
  }
  sizeCanvas();
  const scene = new T.Scene();
  scene.background = Grotto.fog;
  const cam = new T.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 26); scene.add(cam);
  addEventListener('resize', () => { sizeCanvas(); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });

  // ---- 世界 ----
  // 世界要等伺服器給種子才建：同一個世界的所有人，礦脈分布一模一樣
  let W = null;
  // Display labels only. World IDs, hardness and inventory counts are unchanged.
  const ORE = MineWorld.ORE.map((o,id)=>id?{...o,name:id===1?'銅頁石':o.name,hex:Grotto.palette[id]}:o);
  // 漂浮孢子（跟著玩家，營造生物發光的空氣感）
  const SPORES = 60, sporeG = new T.BufferGeometry(), sporeP = new Float32Array(SPORES * 3), sporeC = new Float32Array(SPORES * 3), sporeSeed = new Float32Array(SPORES);
  for (let i = 0; i < SPORES; i++) { sporeSeed[i] = Math.random() * 100; const c = new T.Color([0xffdb88, 0xfff4c5, 0x91f1db][i % 3]); sporeC.set([c.r, c.g, c.b], i * 3); }
  sporeG.setAttribute('position', new T.BufferAttribute(sporeP, 3)); sporeG.setAttribute('color', new T.BufferAttribute(sporeC, 3));
  const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); return new T.CanvasTexture(c); })();
  const spores = new T.Points(sporeG, new T.PointsMaterial({size:0.032, map:dot, vertexColors:true, transparent:true, opacity:0.53, depthWrite:false, blending:T.AdditiveBlending}));
  spores.frustumCulled = false; scene.add(spores);

  // ---- 玩家 ----
  const P = {pos:new T.Vector3(0, 0.05, 6), vel:new T.Vector3(), yaw:Math.PI, pitch:-0.05, ground:false, move:0, strafe:0, turn:0, keys:{}};
  const EYE = 1.62, RAD = 0.32;
  const solidAt = (x, y, z) => W.sample(x, y, z) > 0.02;
  function bodyHit(x, y, z) { for (const h of [0.35, 0.95, 1.55]) for (const [dx, dz] of [[0,0],[RAD,0],[-RAD,0],[0,RAD],[0,-RAD]]) if (solidAt(x + dx, y + h, z + dz)) return true; return false; }
  function physics(dt) {
    // 轉向：搖桿左右推越多轉越快，角速度有加減速（不會一推就猛轉、一放就急停）
    P.tv = (P.tv || 0) + ((P.turn * Math.abs(P.turn) * 2.4) - (P.tv || 0)) * (1 - Math.exp(-dt * 9));
    if (Math.abs(P.tv) > 1e-4) { const d = P.tv * dt; P.yaw -= d; aim.base -= d; aim.yawT -= d; lookBase.yaw = P.yaw; lookTarget = null; }
    const fwd = new T.Vector3(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)), right = new T.Vector3(-fwd.z, 0, fwd.x);
    const k = P.keys, mv = new T.Vector3();
    if (!P.lock) mv.addScaledVector(fwd, (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0) + P.move).addScaledVector(right, (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0) + P.strafe);   // 鍛造中按鍵拿去鍛造，人不動
    if (mv.lengthSq() > 1) mv.normalize();
    // 走路：速度有加減速（約 0.25 秒到全速、0.15 秒停下），不會一頓一頓
    const sp = 4.2; P.hv = P.hv || new T.Vector3(); const want = mv.multiplyScalar(sp), acc = want.lengthSq() > P.hv.lengthSq() ? 16 : 26;
    P.hv.x += Math.max(-acc * dt, Math.min(acc * dt, want.x - P.hv.x)); P.hv.z += Math.max(-acc * dt, Math.min(acc * dt, want.z - P.hv.z));
    for (const ax of ['x', 'z']) { const step = P.hv[ax] * dt; if (Math.abs(step) < 1e-5) continue; const nx = P.pos.x + (ax === 'x' ? step : 0), nz = P.pos.z + (ax === 'z' ? step : 0);
      if (!bodyHit(nx, P.pos.y, nz)) { P.pos.x = nx; P.pos.z = nz; }
      else if (P.ground && !bodyHit(nx, P.pos.y + 0.45, nz)) { P.pos.x = nx; P.pos.z = nz; P.pos.y += 0.45; }   // 爬上小台階（鏡頭高度另外平滑，不會一跳）
      else P.hv[ax] = 0; }   // 撞牆：這個方向的速度歸零（沿著牆滑）
    const wasGround = P.ground;
    P.vel.y -= 22 * dt; if (!P.lock && k.Space && P.ground) { P.vel.y = 6.5; P.ground = false; }
    let ny = P.pos.y + P.vel.y * dt; P.ground = false;
    // 找地面：在 [lo, hi] 之間二分到 5 mm（以前用 4 cm 一格往上推，每幀上下抖，畫面會一直晃）
    const surface = (lo, hi) => { for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (solidAt(P.pos.x, m, P.pos.z)) lo = m; else hi = m; } return hi; };
    if (P.vel.y <= 0) {
      if (solidAt(P.pos.x, ny, P.pos.z)) { ny = surface(ny, ny + 1.2); P.vel.y = 0; P.ground = true; }
      else if (wasGround && solidAt(P.pos.x, ny - 0.25, P.pos.z)) { ny = surface(ny - 0.25, ny); P.vel.y = 0; P.ground = true; }   // 下坡時貼著地走，不要一彈一彈
    } else if (solidAt(P.pos.x, ny + 1.75, P.pos.z)) { P.vel.y = 0; ny = P.pos.y; }
    P.pos.y = Math.max(W.YB + 1, ny);
  }

  // ---- 弦月鎬：保留原握點動畫，縮短鏡頭空間距離以免穿牆 ----
  const pick = new T.Group(), closeUp = new T.Group(), wrist = new T.Group(), body = new T.Group();
  const turn = new T.Group(), tipMark = new T.Object3D();
  cam.add(closeUp); closeUp.scale.setScalar(.31); closeUp.add(pick); pick.add(wrist); wrist.add(turn); turn.add(body);
  const forge = Grotto.equip(body);
  // 以握把為轉軸：握點大約在鎬柄下方三成的位置（模型沿 y 軸立著）
  { const bb = new T.Box3().setFromObject(body), c = bb.getCenter(new T.Vector3()), gy = bb.min.y + (bb.max.y - bb.min.y) * 0.3; body.position.set(-c.x, -gy, -c.z); wrist.position.set(c.x, gy, c.z); }
  // VR 手感：鎬頭轉 90°，尖端朝前（往前劈時是尖端先碰到岩壁）；在最前面的尖端放一個標記，算碰撞用
  turn.rotation.y = -Math.PI / 2;
  function findTip() { const r0 = turn.rotation.y; turn.rotation.y = -Math.PI / 2; pick.updateMatrixWorld(true); const inv = new T.Matrix4().copy(wrist.matrixWorld).invert(), v = new T.Vector3(), pts = [];
    body.traverse(o => { if (!o.isMesh) return; const pa = o.geometry.attributes.position; for (let i = 0; i < pa.count; i += 1) pts.push(v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv).clone()); });
    const topY = Math.max(...pts.map(p => p.y)), head = pts.filter(p => p.y > topY - 0.25);   // 鎬頭：最上面那一段
    const tip = head.reduce((a, b) => (b.z < a.z ? b : a), head[0] || new T.Vector3(0, 0.3, -0.15));   // 最前面（-z）的尖端
    tipMark.position.copy(tip); if (!tipMark.parent) wrist.add(tipMark); turn.rotation.y = r0; }
  findTip();
  const REST_VR = {x:.2, y:-.17, z:-.453, rx:-.32, ry:-.09, rz:.18}, REST_KB = {x:.32, y:-.19, z:-.453, rx:-.32, ry:-.09, rz:.29};
  let REST = REST_VR;
  let swing = null;    // {t, kind, dur, hitAt, done}
  // 手機姿態（相對於「歸零」時的方向）：瞄準和礦鎬都跟著它
  const aim = {q:new T.Quaternion(), tq:new T.Quaternion(), at:0, frozen:false, base:Math.PI, yawT:Math.PI, pitchT:0};
  let recoil = 0;
  const phoneLive = () => aim.at > 0 && performance.now() - aim.at < 1500;
  const DZ = 0.6;   // 手機左右偏 ±34° 內：畫面直接跟著轉；超過就持續往那邊轉（可以轉一整圈）
  // 視角鎖：只在「真的在揮鎬」時鎖。判斷交給手機（它直接讀陀螺儀，>250°/s 才算揮；看四周轉不到這麼快）。
  // 以前用螢幕這邊收到訊息的間隔算速度：網路一抖，兩包同時到，速度就被算得超大，連慢慢抬頭看都會被鎖住 → 上下看很卡。
  // 手機旗標到螢幕會晚一點，所以鎖的時候把視角退回 0.15 秒前（揮之前）的方向。
  const hist = [];   // 最近 0.5 秒的視角目標 {t, base, yawT, pitchT, q}
  function startHold(now) {
    if (aim.holdOn) return;
    aim.holdOn = true; aim.holdStart = now; aim.armed = false;
    // 劈之前通常會先往後舉一下（影片裡的動作），那段不夠快、不會觸發鎖定，視角已經被帶著往上了。
    // 所以往回找「揮之前手是穩的」那一刻：0.12 秒前往回找，第一個轉速 < 30°/s 的時間點；找不到就用最舊的（0.5 秒前）。
    let h = null;
    for (let i = hist.length - 1; i > 0; i--) { if (now - hist[i].t < 120) continue;
      const a = hist[i], b = hist[i - 1], w = 2 * Math.acos(Math.min(1, Math.abs(a.q.dot(b.q)))) / Math.max(0.008, (a.t - b.t) / 1000);
      if (w < 0.5) { h = a; break; } }
    if (!h) h = hist[0];
    if (h) { aim.base = h.base; aim.yawT = h.yawT; aim.pitchT = h.pitchT; aim.preQ = h.q.clone(); } else aim.preQ = aim.tq.clone();
  }
  function holding(now) {
    if (!aim.holdOn) return false;
    if (aim.low) return true;   // 手機朝下（放在膝蓋、劈到底）：不是在瞄準，畫面停在之前瞄的地方
    if (now < (aim.holdUntil || 0)) return true;
    // 真的揮了（收到手勢）：手機往下指著停住時也不跟，等舉回揮之前的方向附近（35° 內）才放開，最多 1.6 秒
    if (aim.armed && aim.preQ && now - aim.holdStart < 1600 && 2 * Math.acos(Math.min(1, Math.abs(aim.tq.dot(aim.preQ)))) > 0.6) return true;
    aim.holdOn = false; aim.armed = false; aim.preQ = null; hist.length = 0; return false;
  }
  function stepAim(dt) {
    if (!phoneLive()) return;
    const now = performance.now();
    aim.q.slerp(aim.tq, 1 - Math.exp(-dt * 45));
    const f = new T.Vector3(0, 0, -1).applyQuaternion(aim.q), yaw = Math.atan2(-f.x, -f.z), pitch = Math.asin(Math.max(-1, Math.min(1, f.y)));
    // 手機往下指超過 50°（休息時放膝蓋上、或劈下去的過程）：當作沒在瞄準，視角退回剛才穩定瞄準的方向並停住
    aim.low = pitch < -1.15;   // 手機朝下超過約 66°（放膝蓋上、劈到底）
    if (aim.low) startHold(now);
    aim.frozen = holding(now);
    if (!aim.frozen) {
      const inside = Math.max(-DZ, Math.min(DZ, yaw)), over = yaw - inside;
      aim.base += over * 2.2 * dt;
      aim.yawT = aim.base + inside; aim.pitchT = Math.max(-1.1, Math.min(1.1, pitch));
      hist.push({t:now, base:aim.base, yawT:aim.yawT, pitchT:aim.pitchT, q:aim.tq.clone()}); while (hist.length && now - hist[0].t > 700) hist.shift();
    }
    const k = 1 - Math.exp(-dt * 35);
    let dy = aim.yawT - P.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); P.yaw += dy * k; P.pitch += (aim.pitchT - P.pitch) * k;
  }
  function animPick(dt, t) {
    const live = phoneLive(); REST = live ? REST_VR : REST_KB; turn.rotation.y = live ? -Math.PI / 2 : 0;   // 手機＝VR 手（鎬尖朝前）；鍵盤滑鼠＝原本的擺法
    let x = REST.x, y = REST.y + Math.sin(t * 2) * 0.008 + (P.move || P.strafe || anyKey() ? Math.sin(t * 9) * 0.015 : 0), z = REST.z, rx = REST.rx, rz = REST.rz;
    if (swing) { const u = (t - swing.t) / swing.dur;
      if (u >= 1) swing = null;
      else if (swing.kind === 'jab') { const f = u < 0.35 ? u / 0.35 : 1 - (u - 0.35) / 0.65; z -= f * 0.45; y += f * 0.12; rx += f * 0.6; }
      else { const raise = u < 0.3 ? Math.sin(u / 0.3 * Math.PI / 2) : 1 - smoothE((u - 0.3) / 0.25), down = u < 0.3 ? 0 : u < 0.55 ? smoothE((u - 0.3) / 0.25) : 1 - (u - 0.55) / 0.45;
        if (swing.dir === 'side') { x += raise * 0.25 - down * 0.55; rz += raise * 0.6 - down * 1.2; z -= down * 0.2; }
        else { y += raise * 0.35 - down * 0.25; rx += raise * 1.1 - down * 1.6; z -= down * 0.25; } }
      if (swing && !swing.done && u >= swing.hitAt) { swing.done = true; strike(swing); } }
    // Keep the longer crescent and wrist in frame. Swing timing and hit tests stay in world space.
    pick.position.set(x, REST.y + (y - REST.y) * .43, z);
    pick.rotation.set(REST.rx + (rx - REST.rx) * .36, REST.ry, rz);
    // 手機當礦鎬：手腕的轉動＝手機轉動扣掉「鏡頭已經跟著轉的部分」，揮下去時鏡頭凍結，礦鎬就整個劈下去
    if (phoneLive()) {
      // 手＝手機（完整跟隨）；碰到岩面那一下，鎬停在岩面上一瞬間（擋住），再回彈
      const hold = performance.now() < vr.blockUntil && vr.blockQ, rel = handCam(hold ? vr.blockQ : aim.q);
      wrist.quaternion.copy(rel);
      wrist.quaternion.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), recoil));   // 命中時往回彈
      wrist.position.y += 0;   // 位置不動，只轉
    } else wrist.quaternion.identity();
    recoil *= Math.pow(0.0004, dt);
  }
  const smoothE = u => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  const anyKey = () => P.keys.KeyW || P.keys.KeyA || P.keys.KeyS || P.keys.KeyD;
  function startSwing(kind, dir, s) { if (swing) return false; swing = {t:clock, kind, dir, s, guided:!!focus, dur:kind === 'jab' ? 0.32 : 0.48, hitAt:kind === 'jab' ? 0.3 : 0.5, done:false}; return true; }


  // ================= VR 手感：手機＝手上的鎬，鎬尖真的碰到岩面才算挖（2026-12-20 使用者：以 VR 遊戲的手感為主） =================
  // 手機姿態 → 手的轉動 → 鎬尖在世界裡的位置。兩次姿態之間的鎬尖軌跡掃過岩面＝碰到；碰到那一刻鎬尖的速度＝力道。
  // 畫面上的鎬是縮小貼在鏡頭前（不會穿牆），透視一樣，所以實際位置＝縮小前的座標 × K。
  const VRK = 1.85;                        // 縮小前的手臂長度倍率：鎬尖離眼睛約 1.4–1.7 m（站到岩壁前一步的距離）
  // 手機直立（歸零的姿勢）＝鎬舉在頭上；往前轉約 90° 鎬尖到胸口前方、再往下是地面
  const HAND_OFF = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), 22 * Math.PI / 180);
  const vr = {prevQ:null, prevTs:0, blockQ:null, blockUntil:0, lastHit:null, armed:true, lastG:0, contactAt:0, reach:null};
  const _m = new T.Matrix4(), _v = new T.Vector3(), _q = new T.Quaternion();
  function camPartQ() { return new T.Quaternion().setFromEuler(new T.Euler(P.pitch, P.yaw - aim.base, 0, 'YXZ')); }
  function handCam(q) { return camPartQ().invert().multiply(q).multiply(HAND_OFF); }
  // 鎬尖的世界座標（給定手機姿態 q）
  function tipWorld(q, out = new T.Vector3()) {
    const hc = handCam(q);
    out.copy(tipMark.position).applyQuaternion(hc).add(wrist.position);     // 鎬尖在 pick 座標
    out.applyMatrix4(pick.matrix).multiplyScalar(VRK);                       // 在 closeUp 座標（縮小前）→ 實際大小的鏡頭座標
    out.applyMatrix4(cam.matrixWorld);
    // 往下劈到腰以下時人會彎腰：鎬尖再往下伸，地面上的礦也敲得到
    const eye = cam.matrixWorld.elements[13], dy = eye - out.y; if (dy > 0.5) { const u = Math.min(1, (dy - 0.5) / 0.5); out.y -= 0.8 * u * u * (3 - 2 * u); }
    return out;
  }
  // 線段 a→b 第一個碰到岩石的點（每 3 cm 取樣）
  function segHit(a, b) {
    const d = _v.copy(b).sub(a), L = d.length(); if (L < 1e-4) return null; d.divideScalar(L);
    let prev = W.sample(a.x, a.y, a.z);
    if (prev > 0) {   // 起點已經在岩石裡（站得太近，鎬舉起來就插在岩壁裡）：從眼睛往鎬尖找岩面，當作在那裡碰到
      const eye = cam.getWorldPosition(new T.Vector3()), to = a.clone().sub(eye), L2 = to.length(), h = W.raycast(eye, to.normalize(), L2 + 0.05);
      return h ? {p:h.p, dir:d.clone(), t:0, embedded:true} : {p:a.clone(), dir:d.clone(), t:0, embedded:true}; }
    for (let t = 0.03; t <= L + 1e-6; t += 0.03) { const x = a.x + d.x * t, y = a.y + d.y * t, z = a.z + d.z * t, v = W.sample(x, y, z);
      if (v > 0) { const tt = t - 0.03 * v / (v - prev + 1e-6); return {p:new T.Vector3(a.x + d.x * tt, a.y + d.y * tt, a.z + d.z * tt), dir:d.clone(), t:tt}; } prev = v; }
    return null;
  }
  // 兩次姿態之間：把鎬尖的弧線切成幾段，找第一個碰到的地方
  function sweep(q0, q1) {
    const n = Math.max(1, Math.min(8, Math.ceil(2 * Math.acos(Math.min(1, Math.abs(q0.dot(q1)))) / 0.12)));
    let a = tipWorld(q0), len = 0;
    for (let i = 1; i <= n; i++) { const qi = q0.clone().slerp(q1, i / n), b = tipWorld(qi), h = segHit(a, b); len += a.distanceTo(b); if (h) { h.q = qi; h.len = len - b.distanceTo(h.p); return h; } a = b; }
    return {len};
  }
  function onHandQ(nq, ts) {
    if (held || trip || swing) { vr.prevQ = null; return; }
    if (!W || fui.step || !vr.prevQ) { vr.prevQ = nq.clone(); vr.prevTs = ts; return; }
    const dt = Math.max(0.008, Math.min(0.12, (ts - vr.prevTs) / 1000)), now = performance.now();
    const r = sweep(vr.prevQ, nq), tipNow = tipWorld(nq);
    if (vr.lastHit && tipNow.distanceTo(vr.lastHit) > 0.3) vr.armed = true;          // 把鎬拉回來離開岩面，才能再敲一下
    // 只算往前劈：這一段鎬尖是往下或往前走（舉起來、收回來碰到不算）。用鎬尖位移判斷，不受手抖影響
    const t0p = tipWorld(vr.prevQ), mv = tipNow.clone().sub(t0p), fwd = mv.y < 0.02 || mv.dot(new T.Vector3(-Math.sin(P.yaw), 0, -Math.cos(P.yaw))) > 0;
    if (window.__vrlog) { __vrlog.push([Math.round(now), r.p ? 1 : 0, fwd ? 1 : 0, vr.armed ? 1 : 0, +(r.len / dt).toFixed(1), +tipNow.distanceTo(cam.position).toFixed(2)]); if (__vrlog.length > 300) __vrlog.shift(); }
    if (r.p && fwd && vr.armed && now > vr.blockUntil) {
      const v = r.len / dt;                                                          // 鎬尖速度（m/s）
      const floorOnly = r.p.y < P.pos.y + 0.15 && !glints.some(g => g.visible && g.position.distanceTo(r.p) < 1.0);
      if (v > 2.2 && floorOnly) { vr.armed = false; vr.lastHit = r.p.clone(); vr.blockQ = r.q.clone(); vr.blockUntil = now + 80; sfx('clank'); net && net.send({t:'tap'}); }   // 敲到地面：咚一聲、鎬停一下，不挖（放下鎬時常會碰到）
      else if (v > 2.2) {
        const s = Math.max(0.08, Math.min(1, (v - 3) / 12));
        vr.armed = false; vr.lastHit = r.p.clone(); vr.blockQ = r.q.clone(); vr.blockUntil = now + 90 + 90 * s; vr.contactAt = now;
        strike({kind:'swing', dir:'down', s, hitP:r.p, hitD:r.dir, speed:v});
        startHold(now); aim.holdUntil = Math.max(aim.holdUntil || 0, now + 200); aim.armed = true;
      }
    }
    vr.prevQ = nq.clone(); vr.prevTs = ts;
  }
  // 「劈下去會打到哪裡」：從現在的手往前劈一圈，第一個碰到的點畫準星；搆不到就變淡（要走近）
  let reachT = 0;
  function stepReach(dt) {
    if (!phoneLive() || fui.step || (reachT -= dt) > 0) return; reachT = 0.05;
    const base = aim.tq.clone(); let a = tipWorld(base), hit = null;
    let th = 8; for (; th <= 170 && !hit; th += 8) { const q = base.clone().multiply(_q.setFromAxisAngle(new T.Vector3(1, 0, 0), -th * Math.PI / 180)), b = tipWorld(q); hit = segHit(a, b); a = b; }
    let near = null; if (hit) for (const g of glints) if (g.visible && g.position.distanceTo(hit.p) < 1.0) { near = g; break; }
    vr.reach = hit ? {p:hit.p, glint:!!near, deg:th - 8} : null;
  }

  // ---- 挖掘 ----
  const bag = [0, 0, 0, 0, 0], bagCells = [0, 0, 0, 0, 0];
  let shake = 0, hinted = false, eyeY = null;
  function aimDir() { return new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); }
  // 準星附近 30° 內、4.6 m 內看得到的閃光：劈下去會自動打那裡；準星變金色也是用同一個判斷，金色＝劈下去一定打得到
  function snapGlint(o, fwd) { let best = null;
    for (const g of glints) { if (!g.visible) continue; const v = g.position.clone().sub(o), d = v.length(); if (d > 4.6) continue; const ang = v.normalize().angleTo(fwd); if (ang < .52 && (!best || ang < best.ang)) {
        best = {ang, d, v, b:g.userData.b};
        if (g.userData.b === focus) return best;
      } }
    return best; }
  // ---- 打擊感 ----
  const ORE_TOUGH = [0, 1.3, 1.0, 0.8, 0.65];      // 一下的裂痕倍率：銅頁石最脆、虹晶最硬
  const oreHP = new Map();                          // 每顆礦目前的裂痕（0–1），只存在這台電腦
  let hitStop = 0, kick = 0, push = 0; const pushDir = new T.Vector3();
  function impact(p, dir, s, broke) {
    hitStop = .018 + .018 * s + (broke ? .022 : 0);  // 頓一下：越用力停越久（打到東西的「卡」感）
    kick = 0.015 + 0.05 * s; push = 0.04 + 0.1 * s; pushDir.copy(dir).normalize();
    shake = 0.03 + 0.09 * s + (broke ? 0.05 : 0);
    recoil = -0.3 - 0.45 * s;
    const fl = $('hitflash'); if (fl && (s > 0.7 || broke)) { fl.style.transition = 'none'; fl.style.opacity = broke ? 0.35 : 0.12 + 0.18 * s; requestAnimationFrame(() => { fl.style.transition = 'opacity .25s'; fl.style.opacity = 0; }); }
    const big = $('bigHit'); if (big && (s > 0.85 || broke)) { big.textContent = broke ? '碎！' : '重擊！'; big.classList.remove('on'); void big.offsetWidth; big.classList.add('on'); }
  }
  // 礦上的裂痕：程序畫一張裂紋貼圖，越裂越大越亮，碎開就消失
  const crackTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.strokeStyle = '#fff'; g.lineCap = 'round';
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const br = (x, y, a, len, w) => { if (len < 6 || w < 0.6) return; const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke(); br(x2, y2, a + (rnd() - 0.5) * 0.9, len * 0.72, w * 0.75); if (rnd() < 0.55) br(x2, y2, a + (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd() * 0.6), len * 0.55, w * 0.6); };
    for (let i = 0; i < 7; i++) br(64, 64, i / 7 * Math.PI * 2 + rnd() * 0.5, 16 + rnd() * 10, 3.2);
    const t = new T.CanvasTexture(c); return t; })();
  const cracks = new Map();
  function crack(k, p, dir, prog, t, broke) {
    let sp = cracks.get(k);
    if (broke) { if (sp) { scene.remove(sp); sp.material.dispose(); cracks.delete(k); } $('prog').classList.remove('on'); return; }
    if (!sp) { sp = new T.Sprite(new T.SpriteMaterial({map:crackTex, color:ORE[t].hex, transparent:true, depthWrite:false, blending:T.AdditiveBlending})); scene.add(sp); cracks.set(k, sp);
      if (cracks.size > 6) { const [k0, s0] = cracks.entries().next().value; scene.remove(s0); cracks.delete(k0); } }
    sp.position.copy(p).addScaledVector(dir, -0.06); sp.scale.setScalar(0.45 + prog * 1.1); sp.material.opacity = 0.35 + prog * 0.65; sp.material.rotation = prog * 0.6;
    const pr = $('prog'); pr.style.setProperty('--p', prog); pr.style.setProperty('--c', '#' + ORE[t].hex.toString(16).padStart(6, '0')); pr.dataset.v = Math.round(prog * 100) + '%'; pr.classList.add('on'); clearTimeout(pr._t); pr._t = setTimeout(() => pr.classList.remove('on'), 2500);
  }
  function strike(sw) {
    if (!W || fui.step) return;
    if (digs?.full) { toast('待同步紀錄已滿，連線恢復後再挖', 0xffb347); return; }
    // 用手機的時候：打擊方向＝揮之前瞄的方向（視角目標），不是揮到一半鏡頭還在回彈的方向
    const aimNow = () => phoneLive() && !sw.guided ? new T.Vector3(0, 0, -1).applyEuler(new T.Euler(aim.pitchT, aim.yawT, 0, 'YXZ')) : aimDir();
    const o = cam.getWorldPosition(new T.Vector3()); let hit = sw.hitP ? {p:sw.hitP.clone()} : W.raycast(o, aimNow(), 4.4), dir = sw.hitD ? sw.hitD.clone() : aimNow(), snapB = null, pwB = 1, hardOre = false;
    if (sw.hitP) { let best = null; for (const g of glints) { if (!g.visible) continue; const d = g.position.distanceTo(sw.hitP); if (d < 1.0 && (!best || d < best.d)) best = {d, b:g.userData.b}; } if (best) snapB = best.b; }
    // 吸附礦的閃光：準星附近（30° 內）、伸手可及（4.6 m）的閃光優先，手機揮鎬很難精準瞄準
    if (!sw.hitP) {
      let best = snapGlint(o, aimNow());
      if (sw.guided && focus && target?.b === focus && target.d <= 4.5) {
        best = {b:focus, v:target.p.clone().sub(o).normalize(), d:target.d};
      }
      if (best) { const h = W.raycast(o, best.v, best.d + 0.6); if (h) { hit = h; dir = best.v; snapB = best.b; } } }
    // 自動對準：準星沒對到岩壁時，往附近小範圍找最近的岩面（手機揮鎬時很難精準瞄準）
    if (!hit && !sw.hitP) { const e = new T.Euler(0, 0, 0, 'YXZ'); for (const [dp, dy] of [[-0.25, 0], [0.25, 0], [0, 0.3], [0, -0.3], [-0.45, 0], [-0.25, 0.3], [-0.25, -0.3], [0.45, 0], [-0.7, 0], [0.7, 0]]) {
        e.set(P.pitch + dp, P.yaw + dy, 0); const d = new T.Vector3(0, 0, -1).applyEuler(e), h = W.raycast(o, d, 4.2); if (h && h.p.y > P.pos.y + 0.25 && (!hit || h.t < hit.t)) { hit = h; dir = d; } } }   // 自動對準不要找到地面（地面挖不下去）
    if (!hit) { holdMine(false); sfx('woosh'); toast('走近金色閃光，或使用帶路', 0x8fa6c4); net && net.send({t:'hit', ore:0, miss:true}); return; }
    // 力道 s（0.08–1）：手機那邊用揮的角速度算，慢劈 ≈0.2、用力劈 ≈1
    const s = Math.max(0.08, Math.min(1, sw.s == null ? 0.7 : +sw.s));
    const q2 = v => Math.round(v * 100) / 100, ry = sw.dir === 'side' ? 0.9 : 0.7;
    const resonance = sw.chain || 0;
    // 打在礦上（閃光）：裂痕累積到 100% 礦才碎開。快劈一下就碎，慢劈要好幾下；越稀有越硬（2026-12-19 使用者：快慢要有不同敲擊進度）
    let prog = null, broke = false;
    const PS = stats(), tooHard = snapB && PS.tier < (PS.need || [0, 0, 0, 2, 3])[snapB.t];
    if (tooHard) snapB = null, hardOre = true;   // 鎬不夠好：這種礦挖不動，當成一般岩壁
    if (snapB) { const k = blobKey(snapB), tough = ORE_TOUGH[snapB.t] + PS.sharp * Math.max(0, 1.3 - ORE_TOUGH[snapB.t]), dmg = (0.25 + 0.75 * s * s) * tough * PS.power * (resonance ? 1.6 : 1);
      prog = Math.min(1, (oreHP.get(k) || 0) + dmg); broke = prog >= 0.999;
      if (broke) oreHP.delete(k); else oreHP.set(k, prog);
      crack(k, hit.p, dir, prog, snapB.t, broke); }
    // 岩壁：挖掉的大小跟力道成正比（慢劈只敲下一小塊，用力劈一大塊）
    let R = (0.75 + 0.6 * s) * (1 + PS.wide), pw = Math.min(7.5, (1.3 + 2.2 * s) * PS.power); if (sw.dir === 'side') R *= 1.1; R = Math.min(2.1, R);
    const pts = [hit.p.clone().addScaledVector(dir, 0.1)];
    if (snapB && !broke) { R = 0.55; pw = 1.0; }           // 礦還沒碎：只敲下表面一點碎石
    if (hardOre) { R = 0.5; pw = 0.6; }                     // 鎬不夠好：只敲下一點表面
    // 礦碎開：從打到的岩面朝礦心連挖一條短坑（每 0.9 m 一團，最多 3 團），力道依礦的硬度加強；坑口就在你打的地方
    if (snapB && broke) {
      R = 1.2; pw = 2.9;
      const core = W.oreTarget(snapB, P.pos.y)?.point || snapB;
      const to = new T.Vector3().copy(core).sub(hit.p), L = to.length();
      const depth = Math.min(2.6, Math.max(.9, L + .25));
      if (L > 0.01) { to.normalize(); for (let d = 0.9; d < depth + 0.45 && pts.length < 3; d += 0.9) pts.push(hit.p.clone().addScaledVector(to, Math.min(d, depth))); }
      pwB = 1.4 + W.ORE[snapB.t].hard * 0.6; }
    // 先取到小數第二位再挖：跟伺服器存下來、別人重播的數字一模一樣，大家的礦坑才不會有誤差
    // A successful beat widens the real excavation, never an invented award.
    // Keep every record within the replay limits, including the rainbow vein.
    if (resonance && !hardOre && (broke || !snapB)) {
      const extra = (resonance === 3 ? .58 : .1 * resonance) + (ME?.pick.sigil === 'rift' ? .28 : 0);
      R = Math.min(2.1, R + extra);
      pw = Math.min(8 / pwB, pw * (resonance === 3 ? 1.35 : 1.05));
    }
    const pwF = q2(pw * pwB), r = {solid:0, hard:0, mined:[0, 0, 0, 0, 0]};
    // 地面不能往下挖：挖的中心最低在腳上 0.3 m，世界那邊只挖中心以下 0.3 m 以內 → 最低挖到跟腳一樣平，不會把自己挖進坑裡出不來。
    // 打在比腰高的岩壁上時，同一個位置再補挖一團貼地的，隧道地面才會跟腳一樣平、走得進去。
    const minY = P.pos.y + 0.3;
    if (pts[0].y > P.pos.y + 0.9) pts.splice(1, 0, new T.Vector3(pts[0].x, minY, pts[0].z));
    pts.forEach((c, i) => { if (c.y < minY) c.y = minY; c.set(q2(c.x), q2(c.y), q2(c.z)); const ri = W.carve(c, q2(R), pwF, ry);
      if (ri.solid) shareCarve(c, q2(R), pwF, ry);
      r.solid += ri.solid; r.hard += ri.hard; ri.mined.forEach((v, t) => r.mined[t] += v); });
    if (r.solid) glintT = 0;
    if (snapB && broke && !r.solid) {
      holdMine(false); cancelTrip(); glintT = 0;
      promptFor('換個礦點試試，按帶路繼續');
    }
    mySwing = 1; window.__strikes = (window.__strikes || 0) + 1; (window.__strikeT = window.__strikeT || []).push([Math.round(performance.now()), sw.kind, sw.dir]); if (window.__strikeT.length > 256) window.__strikeT.shift(); window.__lastStrike = {snap:!!snapB, n:pts.length, pw:pwF, solid:r.solid, mined:r.mined, feet:+P.pos.y.toFixed(2), pts:pts.map(c => +c.y.toFixed(2)), blob:snapB ? [+snapB.y.toFixed(2), +snapB.rad.toFixed(2), +new T.Vector3(snapB.x, snapB.y, snapB.z).distanceTo(P.pos).toFixed(2)] : null};
    impact(hit.p, dir, s, broke);
    burst(hit.p, r, s);
    let got = 0, gotT = 0;
    // 這一下挖到幾顆：先在本機估（馬上有回饋），背包的正式數字以伺服器回的為準（setMe）
    for (let t = 1; t <= 4; t++) if (r.mined[t]) { const est = Math.ceil((bagCells[t] + r.mined[t]) / 2) - Math.ceil(bagCells[t] / 2); bagCells[t] += r.mined[t]; if (est > 0) { got += est; gotT = t; if (!WI.online) bag[t] += est; } }
    const [near, nt] = W.oreProx(hit.p.x, hit.p.y, hit.p.z);
    sfx('hit', s);
    if (got) { if (!WI.online) { const haul = [0,0,0,0,0]; haul[gotT] = got; credit(haul); renderBag(); }
      if (gotT >= 2 && padOn && !dust && !WI.online) startDust(gotT); }   // 連線時岩灰由伺服器發（ack 裡的 dust）   // 比較稀有的礦（翠晶以上）上面蓋著岩灰：手機吹氣吹乾淨多拿一顆
    else if (prog != null && !broke) sfx('crack', prog);
    else if (hardOre) { const nb = snapGlint(o, aimNow()), t = nb && nb.b ? nb.b.t : 3; toast(`${ORE[t].name}太硬了：要${t >= 4 ? '熔晶鎬' : '翠晶鎬'}以上才挖得動（到大廳鍛造坊打一把）`, ORE[t].hex); sfx('clank'); }
    else if (r.hard) { toast('底岩，挖不動', 0x8fa6c4); sfx('clank'); }
    else if (!r.solid) { toast('地面挖不下去：往前面的岩壁挖', 0x8fa6c4); sfx('clank'); }
    else if (near < 2.5 && !hinted) { hinted = true; toast('碎石帶著光…附近有礦', ORE[nt].hex); }
    net && net.send({t:'hit', ore:gotT, n:got, total:gotT ? bag[gotT] : 0, hard:!!r.hard && !r.solid, near:near < 2.5, s:+s.toFixed(2), prog:prog == null ? undefined : +prog.toFixed(2), oreT:snapB ? snapB.t : 0});
  }
  // Short strokes of hot sparks, a handful of falling chips and an ore flash.
  const bits=[], bitMesh=new T.InstancedMesh(new T.OctahedronGeometry(1),new T.MeshBasicMaterial(),48);
  bitMesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(48*3),3);
  bitMesh.count=0;bitMesh.frustumCulled=false;scene.add(bitMesh);
  function burst(p,r,s=0.7){
    const ore=r.mined.findIndex((v,i)=>i&&v), dir=aimDir();
    for(let i=0;i<Math.round((ore>0?21:14)*(0.5+s*0.9));i++){
      const spark=i>=4,flash=ore>0&&i===4;
      const v=new T.Vector3(Math.random()-.5,Math.random()-.27,Math.random()-.5)
        .multiplyScalar((spark?8:4)*(0.6+s*0.7)).addScaledVector(dir,-1.9);
      const life=flash?.12:spark?.14+Math.random()*.15:.53;
      const color=flash?0xfff8d2:spark?(i%2?0xffaf35:0xffdf74):0x574838;
      bits.push({p:p.clone().addScaledVector(dir,-.05),v,spark,flash,life,color:new T.Color(color)});
    }
    if(bits.length>48)bits.splice(0,bits.length-48);
  }
  const shard=new T.Object3D(),axis=new T.Vector3(0,1,0),direction=new T.Vector3();
  function stepBits(dt){
    let n=0;
    for(let i=bits.length-1;i>=0;i--){
      const b=bits[i]; b.life-=dt;
      if(b.life<=0){bits.splice(i,1);continue;}
      b.v.y-=dt*10;b.p.addScaledVector(b.v,dt);
      shard.position.copy(b.p);
      shard.quaternion.setFromUnitVectors(axis,direction.copy(b.v).normalize());
      if(b.flash)shard.scale.setScalar(b.life*1.8);
      else if(b.spark)shard.scale.set(.011,Math.min(.15,b.life),.011);
      else shard.scale.set(.042,.064,.035);
      shard.updateMatrix();bitMesh.setMatrixAt(n,shard.matrix);bitMesh.setColorAt(n++,b.color);
    }
    bitMesh.count=n;bitMesh.visible=n>0;
    if(n)bitMesh.instanceMatrix.needsUpdate=bitMesh.instanceColor.needsUpdate=true;
  }

  // ---- 音效（WebAudio 合成，不用音檔）----
  let ac = null; const audio = () => ac || (ac = new (window.AudioContext || window.webkitAudioContext)());
  // 電腦這邊的聲音：瀏覽器規定要在這個頁面點一下才放得出聲音。沒點過就顯示「點一下開聲音」
  const amb = {on:false, grind:null};
  function unlockPC() { try { const a = audio(); if (a.state === 'suspended') a.resume(); if (!amb.on && a.state !== 'suspended') startAmbience(); } catch (e) {} $('sound').classList.toggle('hidden', !!ac && ac.state === 'running'); }
  addEventListener('pointerdown', unlockPC); addEventListener('keydown', unlockPC);
  setInterval(() => { if (ac && ac.state === 'running') { $('sound').classList.add('hidden'); if (!amb.on) startAmbience(); } }, 1000);
  function startAmbience() {
    const a = audio(); amb.on = true; const n = a.sampleRate * 4, buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }   // 棕色雜訊：洞窟的低鳴
    const src = a.createBufferSource(); src.buffer = buf; src.loop = true; const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220; const g = a.createGain(); g.gain.value = 0.07;
    src.connect(f); f.connect(g); g.connect(a.destination); src.start();
    // 研磨聲（鍛造切割、開刃時用，平常關著）
    const gs = a.createBufferSource(), gb = a.createBuffer(1, a.sampleRate, a.sampleRate), gd = gb.getChannelData(0); for (let i = 0; i < gd.length; i++) gd[i] = Math.random() * 2 - 1;
    gs.buffer = gb; gs.loop = true; const gf = a.createBiquadFilter(); gf.type = 'bandpass'; gf.frequency.value = 2600; gf.Q.value = 1.4; const gg = a.createGain(); gg.gain.value = 0; gs.connect(gf); gf.connect(gg); gg.connect(a.destination); gs.start(); amb.grind = {g:gg, f:gf};
    // 水滴：偶爾一聲
    (function drip() { if (a.state === 'running') { const t = a.currentTime, o = a.createOscillator(), og = a.createGain(); o.frequency.setValueAtTime(1400 + Math.random() * 900, t); o.frequency.exponentialRampToValueAtTime(500, t + 0.12); o.connect(og); og.connect(a.destination); og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.04, t + 0.005); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.25); o.start(t); o.stop(t + 0.3); }
      setTimeout(drip, 2500 + Math.random() * 6000); })();
  }
  function grindSound(level, pitch = 1) { if (!amb.grind) return; const t = audio().currentTime; amb.grind.g.gain.setTargetAtTime(Math.min(0.35, level * 0.3), t, 0.05); amb.grind.f.frequency.setTargetAtTime(1800 + 1800 * pitch, t, 0.08); }
  function sfx(kind, v = 0.7) { try { const a = audio(), t = a.currentTime, g = a.createGain(); g.connect(a.destination);
    if (kind === 'hit') {   // 命中：低頻悶響（越用力越重越長）＋石頭碎裂的高頻
      const o = a.createOscillator(), og = a.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(120 + 60 * v, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.18 + 0.12 * v); o.connect(og); og.connect(a.destination);
      og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.25 + 0.55 * v, t + 0.005); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.25 + 0.15 * v); o.start(t); o.stop(t + 0.45);
      const b = a.createBufferSource(), n = Math.floor(a.sampleRate * (0.12 + 0.2 * v)), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.5);
      const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400 + 1600 * v; f.Q.value = 0.8; b.buffer = buf; b.connect(f); f.connect(g); g.gain.setValueAtTime(0.25 + 0.4 * v, t); b.start(t); return; }
    if (kind === 'step') { const b = a.createBufferSource(), n = Math.floor(a.sampleRate * 0.09), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
      const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380 + Math.random() * 160; b.buffer = buf; b.connect(f); f.connect(g); g.gain.setValueAtTime(0.05 + 0.07 * v, t); b.start(t); return; }
    if (kind === 'crack') { for (let i = 0; i < 3; i++) { const o = a.createOscillator(), og = a.createGain(); o.type = 'square'; o.frequency.value = 2600 + v * 1800 + i * 700; o.connect(og); og.connect(a.destination); og.gain.setValueAtTime(0.0001, t + i * 0.03); og.gain.exponentialRampToValueAtTime(0.05, t + i * 0.03 + 0.003); og.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.03 + 0.08); o.start(t + i * 0.03); o.stop(t + i * 0.03 + 0.1); } return; }
    if (kind === 'clank') { const b = a.createBufferSource(), buf = a.createBuffer(1, a.sampleRate * 0.2, a.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, kind === 'clank' ? 1 : 3);
      const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; b.buffer = buf; b.connect(f); f.connect(g); g.gain.setValueAtTime(0.5, t); b.start(); }
    else if (kind === 'ore' || kind === 'collect') {
      const notes = kind === 'ore' ? [[880, 0], [1320, .06], [1760, .12]] :
        [[v, 0], [v * 1.5, .07]];
      for (const [fq, dl] of notes) { const o = a.createOscillator(), og = a.createGain(); o.type = 'triangle'; o.frequency.value = fq; o.connect(og); og.connect(a.destination); og.gain.setValueAtTime(0.0001, t + dl); og.gain.exponentialRampToValueAtTime(0.18, t + dl + 0.01); og.gain.exponentialRampToValueAtTime(0.0001, t + dl + 0.5); o.start(t + dl); o.stop(t + dl + 0.6); } }
    else if (kind === 'woosh') { const o = a.createOscillator(); o.frequency.setValueAtTime(320, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.2); o.connect(g); g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22); o.start(); o.stop(t + 0.25); }
  } catch (e) {} }

  // ---- HUD ----
  function renderBag() {
    const list = $('bag');
    if (!list.children.length) list.innerHTML = [1, 2, 3, 4].map(t =>
      `<span>${Panel.stone(t)}${ORE[t].name}<b></b></span>`).join('');
    for (let t = 1; t <= 4; t++) {
      const n = list.children[t - 1].lastElementChild;
      if (n.textContent !== String(bag[t])) n.textContent = bag[t];
    }
  }
  renderBag();
  let toastT = null;
  function toast(txt, hex) { const el = $('toast'); el.textContent = txt; el.style.color = '#' + (hex || 0xe8f6ff).toString(16).padStart(6, '0'); el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 1400); }

  // ---- 配對：房間碼＋QR code ----
  const savedRoom = tab.getItem('room');
  const code = /^[A-Z0-9]{4,8}$/.test(savedRoom || '') ? savedRoom : Link.newCode(6);
  tab.setItem('room', code);
  const padURL = `${location.origin}/p/${code}`;
  $('code').textContent = code; $('url').textContent = padURL.replace(/^https?:\/\//, '');
  try { const q = qrcode(0, 'M'); q.addData(padURL); q.make(); $('qr').innerHTML = q.createSvgTag({cellSize:4, margin:0, scalable:true}); }
  catch (e) { $('qr').innerHTML = '<div class="noqr">（QR code 載入失敗，請手動輸入網址）</div>'; }
  let padOn = false, lookTarget = null, padEpoch = 0, moveExpiry = 0;
  const net = Link.link(code, 'screen', onMsg, st => {
    const online = st === 'open', replaced = st === 'replaced';
    if (!online) setPad(false);
    if (replaced) tab.setItem('room', '');
    const localOnly = ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
    $('pairStatus').textContent = replaced ? '配對碼已被其他螢幕使用，請重新整理' :
      !online ? '正在重新連接配對伺服器…' :
      localOnly ? '本機測試中。手機請使用同一網路的電腦 IP 或 HTTPS 網址。' :
      '配對已就緒';
    $('pairStatus').className = online ? 'ok' : 'bad';
  });
  for (const art of ['moss','dusk']) {
    const url = new URL(location.href);
    const current = url.searchParams.get('art') === 'dusk' ? 'dusk' : 'moss';
    url.searchParams.set('art', art);
    $(art).href = url.href;
    if (art === current) $(art).setAttribute('aria-current','true');
  }
  $('copyInvite').onclick = async () => {
    const btn = $('copyInvite');
    try {
      await navigator.clipboard.writeText(padURL);
      btn.textContent = '已複製';
    } catch {
      const selection = getSelection();
      selection.selectAllChildren($('url'));
      btn.textContent = '請手動複製';
    }
    setTimeout(() => { btn.textContent = '複製連結'; }, 2200);
  };
  function stopMotion() {
    cancelTrip(); holdMine(false);
    moveExpiry = 0;
    P.move = P.strafe = P.turn = P.tv = 0;
    P.hv?.set(0, 0, 0);
    lookTarget = null;
    ctl.stickX = ctl.stickY = 0;
    ctl.holdBtn = false;
  }
  function setPad(on) {
    if (padOn) {
      padEpoch++;
      stopMotion();
      aim.at = aim.holdUntil = vr.blockUntil = 0;
      aim.low = aim.armed = aim.holdOn = aim.frozen = false;
      aim.tq.identity(); aim.q.identity();
      hist.length = 0;
      vr.prevQ = vr.reach = null;
      swing = null;
      if (!on) toast('手機已斷線，可用鍵盤繼續，按 P 重新配對', 0xffb347);
    }
    padOn = on; Trail.reset();
    $('link').textContent = on ? '手機已連線' : '手機配對 · P';
    $('link').className = 'chip' + (on ? ' ok' : '');
    if (on) {
      $('pair').classList.add('hidden');
      if (document.pointerLockElement) document.exitPointerLock();
      lookBase.yaw = P.yaw; lookBase.pitch = P.pitch;
      tellPhone();
      toast('手機已連線，請握穩並留出揮動空間', 0x3ef2d0);
    }
    updateControls();
  }
  const lookBase = {yaw:P.yaw, pitch:P.pitch}; let recBuf = [];
  function onMsg(m) {
    if (overlayOpen() && ['act','move','g','q','turn','look','home','recenter'].includes(m.t)) {
      // mineOn is a repeated keepalive. Only one-shot inputs can count as a beat.
      if (Resonance.active && (m.t==='g' || (m.t==='act' && m.a==='listen'))) Resonance.tap();
      return;
    }
    // 新版搖桿會續送按住狀態。即使 TCP 尚未回報中斷也要停止移動。
    if (m.t === 'move' && (m.x || m.y || m.f)) cancelTrip();
    if (m.t === 'move') moveExpiry = m.held ? performance.now() + 1250 : 0;
    if (m.t === 'hello') setPad(!!m.peer);
    else if (m.t === 'peer' && m.role === 'pad') setPad(m.on);
    else if (menuOpen() && padOn && ['act','move','g','q','turn','look','home'].includes(m.t)) return;
    else if (m.t === 'blowp' && dust && m.id === dust.id) $('dustBar').style.width = Math.round(Math.max(0, Math.min(1, +m.p || 0)) * 100) + '%';
    else if (m.t === 'blow' && dust && m.id === dust.id && WI.online) worldNet.send({t:'blow', id:m.id, ok:!!m.ok});   // 伺服器決定給不給
    else if (m.t === 'blow' && dust && m.id === dust.id) { const t = dust.t; dust = null; $('dust').classList.add('hidden');
      if (m.ok) { bag[t] += 1; renderBag(); toast(`吹乾淨了！${ORE[t].name} +1`, ORE[t].hex); sfx('ore'); } else toast('岩灰沒吹掉，這顆就算了', 0x8fa6c4); }
    else if (m.t === 'home' && !fui.step) { stopMotion(); padEpoch++; if (W) P.pos.copy(Trail.landing(W)); P.vel.set(0, 0, 0); P.yaw = aim.base = aim.yawT = Math.PI; P.pitch = aim.pitchT = 0; eyeY = null; toast('回到村子：右邊收購站賣礦、左邊鍛造坊打鎬', 0x3ef2d0); }
    else if (m.t === 'weak') toast('走近岩壁，握緊手機、小幅揮動', 0xffd678);
    else if (m.t === 'name' && typeof m.name === 'string' && m.name.trim()) { const nm = m.name.trim().slice(0, 12); if (nm !== local.getItem('name')) { local.setItem('name', nm); if (WI.online) worldNet.send({t:'hello', pid:PID, name:nm}); } }
    else if (m.t === 'act' && m.a === 'region') goRegion();
    else if (m.t === 'act') act(m);
    else if (m.t === 'g' && fui.step) forgeGesture(m);   // 鍛造中：劈＝錘一下
    else if (m.t === 'g' && m.tap) {
      if (!trip && startSwing('swing', 'down', .8)) sfx('woosh', .6);
    }
    else if (m.t === 'g' && (held || trip || swing)) return;
    else if (m.t === 'g') { const s = Math.max(0, Math.min(1, +m.s || 0.7)), kind = m.type === 'jab' ? 'jab' : 'swing', dir = m.dir === 'side' ? 'side' : 'down';
      // 手機當礦鎬時，礦鎬已經跟著手在動了：直接在這一刻命中，不再播固定動畫
      if (phoneLive()) { const t0 = performance.now(); vr.lastG = t0; startHold(t0); aim.holdUntil = Math.max(aim.holdUntil || 0, t0 + 200); aim.armed = true;   // 揮了：鎖視角到手舉回來
        // VR：要鎬尖真的碰到岩面才算。揮了 0.4 秒都沒碰到 → 提示走近（準星會告訴你搆不搆得到）
        const R0 = vr.reach && {p:vr.reach.p.clone(), glint:vr.reach.glint}, epoch = padEpoch;
        // 手機判定有劈、準星也在搆得到的地方，但這邊的碰撞沒抓到（網路延遲讓姿態跳太大步）：照準星的位置補一下
        setTimeout(() => { if (epoch === padEpoch && vr.contactAt < t0 && R0 && !fui.step && !(R0.p.y < P.pos.y + 0.15 && !R0.glint)) { vr.contactAt = performance.now(); vr.armed = false; vr.lastHit = R0.p.clone();
          strike({kind:'swing', dir:'down', s, hitP:R0.p, hitD:R0.p.clone().sub(cam.position).normalize()}); } }, 160);
        setTimeout(() => { if (epoch === padEpoch && vr.contactAt < t0 && !fui.step) { sfx('woosh'); toast(vr.reach ? '揮空了：鎬尖沒碰到，對準一點' : '揮空了：鎬尖搆不到岩壁，再走近一步', 0x8fa6c4); net && net.send({t:'hit', ore:0, miss:true}); } }, 420); }
      else if (startSwing(kind, dir, s)) sfx('woosh'); }
    else if (m.t === 'look' && isFinite(m.y)) lookTarget = {yaw:lookBase.yaw + m.y * Math.PI / 180, pitch:0};
    else if (m.t === 'move' && fui.step) { ctl.mouse = null; ctl.stickX = +m.x || 0; ctl.stickY = +m.y || 0; }   // 鍛造中：搖桿拿來控制鍛造（沒陀螺儀時）
    else if (m.t === 'move') { const c = v => Math.max(-1, Math.min(1, +v || 0)); if ('x' in m || 'y' in m) { P.move = c(m.y); P.turn = c(m.x); P.strafe = 0; /* 搖桿左右＝轉向，不橫移 */ } else { P.move = c(m.f); P.strafe = 0; } }
    else if (m.t === 'turn' && isFinite(m.dx)) { lookTarget = null; P.yaw -= Math.max(-30, Math.min(30, m.dx)) * Math.PI / 180; P.pitch = 0; lookBase.yaw = P.yaw; }   // 只轉左右，不抬頭低頭
    else if (m.t === 'recenter') { lookTarget = null; P.pitch = 0; lookBase.yaw = P.yaw; lookBase.pitch = 0; aim.base = aim.yawT = P.yaw; aim.pitchT = 0; aim.q.identity(); aim.tq.identity(); toast('視角歸零', 0x3ef2d0); }
    else if (m.t === 'q' && Array.isArray(m.q) && m.q.length === 4 && m.q.every(Number.isFinite)) {
      if (!phoneLive()) { aim.base = aim.yawT = P.yaw; aim.pitchT = P.pitch; }
      const nq = new T.Quaternion(m.q[0], m.q[1], m.q[2], m.q[3]).normalize(), now = performance.now(), dtq = Math.max(0.016, (now - aim.at) / 1000);
      if (m.f) { startHold(now); aim.holdUntil = now + 200; }
      aim.frozen = holding(now);
      aim.tq.copy(nq); aim.at = now; lookTarget = null; onHandQ(nq, +m.ts || now); }
    else if (m.t === 'rec' && Array.isArray(m.d)) { if (m.part === 0) recBuf = []; if (recBuf.length + m.d.length <= 3600) recBuf.push(...m.d); if (m.last && new URLSearchParams(location.search).get('debug') === '1') saveRec(recBuf); }
  }
  function saveRec(rows) { const blob = new Blob([JSON.stringify({cols:['ms', 'ax', 'ay', 'az', 'beta', 'gamma', 'alpha'], rows})], {type:'application/json'}); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `motion-${Date.now()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); toast(`收到手機感測紀錄 ${rows.length} 筆，已下載`, 0x8ab4ff); }

  // ---- 鍵盤滑鼠 ----
  const overlayOpen = () => Village.active || Exchange.active || Resonance.active;
  const menuOpen = () => !$('pair').classList.contains('hidden') || overlayOpen();
  let guideMin, dragging = false;
  function resetKeys() {
    holdMine(false); cancelTrip();
    P.keys = {}; dragging = false;
    ctl.mouseDown = false; ctl.mouse = null;
  }
  function showPair(open) {
    if (fui.step) act({a:'pause'});
    if (open && document.pointerLockElement) document.exitPointerLock();
    resetKeys(); stopMotion(); padEpoch++; swing = null; vr.prevQ = null;
    $('pair').classList.toggle('hidden', !open);
  }
  function capturePointer() {
    if (document.pointerLockElement || solo?.active || padOn || menuOpen() || fui.step) return;
    try { $('c').requestPointerLock?.()?.catch?.(() => {}); } catch {}
  }
  $('link').onclick = () => showPair(true);
  const solo = window.SoloTouch?.bind({
    move(x, y) { cancelTrip(); P.strafe = x; P.move = y; },
    look(dx, dy) {
      cancelTrip();
      P.yaw -= dx * .005;
      P.pitch = Math.max(-1.28, Math.min(1.28, P.pitch - dy * .005));
    },
    mine(held) { holdMine(held); },
    guide() { guideOre(); },
    home() { onMsg({t:'home'}); },
    station() { panelOpen = true; renderPCPanel(); tellPhone(); },
    forge(x, pressed, initial) {
      if (!fui.step) return;
      ctl.mouse = x; ctl.mouseDown = pressed;
      if (initial && fui.step === 'hammer') forgeGesture({s:.65});
    },
  });
  $('depart').onclick = () => {
    showPair(false);
    if (W) guideOre(); else departurePending = true;
  };
  $('lead').onclick = () => guideOre();
  $('kb').onclick = () => { showPair(false); capturePointer(); };
  $('c').addEventListener('click', capturePointer);
  addEventListener('blur', () => { resetKeys(); Resonance.cancel(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { resetKeys(); stopMotion(); Resonance.cancel(); } });
  addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat || overlayOpen()) return;
    if (!fui.step && !menuOpen() && (e.code === 'KeyM' || e.code === 'KeyQ')) {
      e.preventDefault();
      if (e.code === 'KeyM') openVillage(); else listen();
      return;
    }
    if (e.code === 'KeyR' && W && !WI.online) { location.reload(); return; }
    if (e.code === 'KeyP') { showPair(!menuOpen()); return; }
    if (menuOpen()) {
      if (e.code === 'Escape') { showPair(false); }
      return;
    }
    if (e.code === 'Space') e.preventDefault();
    P.keys[e.code] = true;
    if (anyKey() || e.code === 'Space') cancelTrip();
    if (e.code === 'KeyJ' && !fui.step) holdMine(true);
    if (e.code === 'Escape') { cancelTrip(); holdMine(false); if (fui.step) act({a:'pause'}); else if (panelOpen) act({a:'close'}); }
    // E：在站點旁邊時，滑鼠被鎖住（在轉視角）就先放開滑鼠讓你點面板；已經放開就開關面板
    if (e.code === 'KeyE' && station.kind && !fui.step) { if (document.pointerLockElement && panelOpen) document.exitPointerLock(); else { panelOpen = !panelOpen; if (panelOpen && document.pointerLockElement) document.exitPointerLock(); } renderPCPanel(); tellPhone(); }
    if (e.code === 'KeyF' && !fui.step) guideOre();
    if (e.code === 'KeyH' && !fui.step) onMsg({t:'home'});
    if (e.code === 'Space' && fui.step === 'hammer') { e.preventDefault(); forgeGesture({s:0.65}); }
    if (e.code === 'KeyG') guideMin = $('guide').classList.toggle('min'); });
  addEventListener('keyup', e => { P.keys[e.code] = false; if (e.code === 'KeyJ') holdMine(false); });
  addEventListener('mousemove', e => { if (!fui.step && !menuOpen() && (document.pointerLockElement === $('c') || dragging)) { if (Math.abs(e.movementX)+Math.abs(e.movementY) > 1) cancelTrip(); P.yaw -= e.movementX * 0.0022; P.pitch = Math.max(-1.3, Math.min(1.3, P.pitch - e.movementY * 0.0022)); } });
  addEventListener('mousemove', e => { if (fui.step && e.target === $('forgeCv')) ctl.mouse = Math.max(-1, Math.min(1, (e.clientX / $('forgeCv').clientWidth - 0.5) * 2.4)); });
  addEventListener('mousedown', e => { if (fui.step && e.target === $('forgeCv')) { ctl.mouseDown = true; if (fui.step === 'hammer') forgeGesture({s:0.65}); } });
  addEventListener('mouseup', () => { dragging = ctl.mouseDown = false; holdMine(false); });
  addEventListener('mousedown', e => { if (fui.step || menuOpen() || e.target !== $('c') || !W) return;
    dragging = !document.pointerLockElement;
    if (e.button === 0) holdMine(true);
    else if (e.button === 2 && startSwing('jab', 'down', .75)) sfx('woosh'); });
  addEventListener('contextmenu', e => e.preventDefault());

  // ---- 引導：岩壁上的金色閃光（附近有礦）、指向最近閃光的箭頭、左側步驟提示 ----
  const starTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 30); g.addColorStop(0, 'rgba(255,250,220,1)'); g.addColorStop(0.18, 'rgba(255,214,110,.9)'); g.addColorStop(1, 'rgba(255,190,60,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    x.strokeStyle = 'rgba(255,248,210,.95)'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(32, 2); x.lineTo(32, 62); x.moveTo(2, 32); x.lineTo(62, 32); x.stroke(); return new T.CanvasTexture(c); })();
  const glints = []; for (let i = 0; i < 12; i++) { const sp = new T.Sprite(new T.SpriteMaterial({map:starTex, transparent:true, depthWrite:false, blending:T.AdditiveBlending, fog:false})); sp.visible = false; sp.userData.ph = Math.random() * 6; scene.add(sp); glints.push(sp); }
  let glintT = 0, nearest = null;
  let dust = null, dustId = 0, proxSent = {d:-9, t:0};
  const blobKey = b => `${b.x.toFixed(1)},${b.y.toFixed(1)},${b.z.toFixed(1)}`;
  function startDust(t, id) { dust = {id:id ?? ++dustId, t, until:performance.now() + 5600}; net && net.send({t:'dust', id:dust.id, ore:t}); $('dustBar').style.width = '0%'; $('dust').classList.remove('hidden'); }
  function sendProx() {   // 最近的礦閃光有多近：手機用來「滴滴」提示
    if (!net || !padOn) return; const d = nearest ? Math.round(nearest.d * 10) / 10 : -1, now = performance.now();
    if (Math.abs(d - proxSent.d) >= 0.2 || now - proxSent.t > 2000) { proxSent = {d, t:now}; net.send({t:'prox', d}); }
  }
  // 帶路只輸出行走與瞄準，沿用玩家的碰撞、爬階和揮鎬距離。
  let trip = null, focus = null, survey = false, departurePending = false, held = false, padMineUntil = 0;
  let goal = null, target = null, trailStatus = '', stalled = 0;
  const visited = new Set();
  let routeMessage = '', routeUntil = 0;
  function promptFor(msg, seconds = 1.6) { routeMessage = msg; routeUntil = clock + seconds; }
  function cancelTrip() {
    if (trip) {
      P.move = 0; P.hv?.set(0, 0, 0);
      aim.base = aim.yawT = P.yaw; aim.pitchT = P.pitch;
      lookBase.yaw = P.yaw;
      trip = null;
    }
    focus = null; survey = false; departurePending = false;
  }
  function prepareOverlay() {
    resetKeys(); stopMotion();
    padEpoch++; vr.prevQ=null; swing=null;
    if (document.pointerLockElement) document.exitPointerLock();
    if (panelOpen && station.kind) act({a:'close'});
  }
  function openMarket() {
    if (!WI.conn || !ME || !RULES || fui.step || menuOpen()) return;
    prepareOverlay();
    Exchange.open({me:ME,rules:RULES,send:m=>worldNet.send(m),onClose:resetKeys});
  }
  function openVillage() {
    if (fui.step || menuOpen()) return;
    if (!WI.conn || !RULES || !ME) { toast('連上世界後才能進入礦村',0xffd678); return; }
    prepareOverlay();
    Village.open(WORLD_ID, ME, RULES, (kind,tier) => {
      if (kind==='market') openMarket();
      else guideOre(kind,tier);
    });
  }
  function listen() {
    if (!W || menuOpen() || fui.step || document.hidden) return;
    if (trip) { toast('抵達岩壁後按「聽脈」跟拍',0xffdb86); return; }
    const eye=cam.getWorldPosition(new T.Vector3()), dir=aimDir();
    const face=W.raycast(eye,dir,4.4);
    if (!snapGlint(eye,dir) && (!face || face.p.y < P.pos.y + .15)) {
      toast('先靠近岩壁，或按「找礦」跟隨礦燈',0xffdb86); return;
    }
    const vein = focus, selected = survey;
    prepareOverlay();
    focus = vein; survey = selected;
    Resonance.start({
      sigil:ME?.pick.sigil, q:ME?.pick.q || 0, audio:ac, paired:padOn,
      onHit({good,chain}) {
        // Impact on the judged beat. Animate only the follow-through.
        swing={t:clock-.22,kind:'swing',dir:'down',dur:.48,done:true};
        strike({kind:'swing',dir:'down',s:good?1:.34,guided:true,chain:good?chain:0});
      },
      onEnd({best,hits}) {
        vr.prevQ=null; padEpoch++;
        if (hits) promptFor(best===3?'三拍共鳴　震裂岩層':'聽脈命中 '+hits+'／3',2);
      }
    });
  }
  $('listen').onclick=listen;
  $('town').onclick=openVillage;
  function holdMine(down, fromPhone = false) {
    if (!down) { held = false; padMineUntil = 0; return; }
    if (fui.step || menuOpen() || !W || document.hidden) return;
    if (fromPhone) padMineUntil = performance.now() + 1100;
    if (held) return;
    held = true;
    repeatMine();
  }
  function repeatMine() {
    if (!held || swing || trip || fui.step || digs?.full) return;
    if (startSwing('swing', 'down', .8)) sfx('woosh', .6);
  }
  function goalStation() {
    return ME?.forge || goal?.ready ? 'forge' : goal?.canSell ? 'sell' : null;
  }
  function guideOre(destination, tier) {
    if (!W || fui.step || menuOpen()) return;
    if (trip) { cancelTrip(); holdMine(false); promptFor('已停止帶路'); return; }
    guideMin = false;
    stopMotion();
    resetKeys();
    routeUntil = 0;
    const kind = destination === 'ore' ? null : destination || goalStation();
    if (kind && station.kind === kind) {
      panelOpen = true;
      if (document.pointerLockElement) document.exitPointerLock();
      renderPCPanel(); tellPhone(); return;
    }
    if (panelOpen && station.kind) act({a:'close'});
    if (kind) {
      // 回村沿用原有的出生點，從村口走到正確的櫃台。
      if (Math.hypot(P.pos.x, P.pos.z - 6) > 8 || Math.abs(P.pos.y) > 1.5) onMsg({t:'home'});
      const counter = Trail.counter(W, STATIONS.find(st => st.kind === kind), P.pos);
      if (counter) {
        P.pos.copy(counter); P.vel.set(0,0,0); eyeY = null;
        toast('已回到櫃台旁', 0x3ef2d0);
      }
      trip = {kind};
    } else {
      const origin = P.pos.clone(); origin.y += EYE;
      const wanted = tier || goal?.tier;
      const options = Trail.scan(W, origin, P.pos.y, stats(), wanted, true);
      if (tier && !options.some(f => f.b.t === tier)) {
        toast('附近找不到'+ORE[tier].name+'，往更深的坑道再試',0xffd678);
        return;
      }
      const matches = options.filter(f => !wanted || f.b.t === wanted);
      const choices = matches.length ? matches : options;
      const next = choices.find(f => !visited.has(f.b)) || choices[0];
      if (!next) { promptFor('這一帶已挖完，往更深的坑道探索', 3); return; }
      if (visited.has(next.b) || visited.size >= 16) visited.clear();
      visited.add(next.b);
      focus = next.b; survey = !!tier; trip = {kind:'ore'};
      glintT = 0;
    }
    stalled = 0;
    sfx('ore', .3);
  }
  function arrive() {
    const vein = focus, selected = survey;
    cancelTrip();
    focus = vein; survey = selected;
    if (station.kind && !focus) {
      panelOpen = true;
      if (document.pointerLockElement) document.exitPointerLock();
      renderPCPanel(); tellPhone();
    }
  }
  function stepTrip(dt) {
    if (departurePending && !menuOpen()) guideOre();
    if (padMineUntil && performance.now() > padMineUntil) holdMine(false);
    if (trip && (anyKey() || P.turn || P.strafe || fui.step || menuOpen())) cancelTrip();
    if (!trip) return;
    trip.time = (trip.time || 0) + dt;
    if (trip.time > 12) {
      cancelTrip(); holdMine(false); promptFor('前方不好走，按帶路換個方向', 2.5);
      return;
    }
    const to = focus ? target?.b === focus && target.p : STATIONS.find(st => st.kind === trip.kind);
    if (!to) { P.move = 0; return; }
    const dx = to.x - P.pos.x, dz = to.z - P.pos.z, dist = Math.hypot(dx, dz);
    const yaw = Math.atan2(-dx, -dz), dy = Math.atan2(Math.sin(yaw - P.yaw), Math.cos(yaw - P.yaw));
    const pitch = focus ? Math.atan2(to.y - P.pos.y - EYE, dist) : -.06;
    const k = 1 - Math.exp(-dt * 9);
    P.yaw += Math.max(-dt * 4.7, Math.min(dt * 4.7, dy * k));
    P.pitch += (pitch - P.pitch) * k;
    aim.yawT = aim.base = P.yaw; aim.pitchT = P.pitch;
    const gap = dist - (focus ? (phoneLive() ? 1.0 : 1.85) : 2.05);
    P.move = Math.abs(dy) > .36 ? 0 : Math.max(0, Math.min(1, gap * 1.4));
    // 沿岩壁滑動時速度不一定為零，以實際走過的距離判斷是否卡住。
    if (!trip.mark || trip.mark.distanceToSquared(P.pos) > .045 || P.move <= .1) {
      (trip.mark ||= new T.Vector3()).copy(P.pos);
      stalled = 0;
    } else stalled += dt;
    if (stalled > .55 && (focus ? target.d > 4.3 : gap > .5)) {
      cancelTrip(); holdMine(false);
      promptFor('岩壁擋路，再按帶路換個方向', 2.5);
    } else if ((gap < .1 || stalled > .55) && Math.abs(dy) < .06 && Math.abs(pitch - P.pitch) < .08) {
      arrive();
    }
  }
  function updateGlints() {
    const eye = cam.getWorldPosition(new T.Vector3());
    const places = Trail.scan(W, eye, P.pos.y, stats(), goal?.tier);
    if (focus) {
      const same = places.findIndex(f => f.b === focus);
      const f = same < 0 ? Trail.face(W, eye, P.pos.y, focus) : places.splice(same,1)[0];
      if (f) {
        if (f.d > 3.5) Object.assign(f, Trail.barrier(W, eye, P.pos.y, f.point));
        places.unshift(f);
        if (!trip && held && f.d > 4.3) { trip = {kind:'ore'}; stalled = 0; }
      }
      else {
        cancelTrip(); holdMine(false);
        promptFor('這段挖完了，再帶路找下一處');
      }
    }
    target = places[0] || null;
    nearest = target && {p:target.p, d:target.d};
    let n = 0;
    for (const f of places) {
      if (n >= glints.length) break;
      const g = glints[n++];
      g.position.copy(f.p);
      g.visible = true; g.userData.t = f.b.t; g.userData.b = f.b; g.userData.point = f.point;
    }
    for (let i = n; i < glints.length; i++) glints[i].visible = false;
    sendProx();
    if (dust && performance.now() > dust.until) { dust = null; $('dust').classList.add('hidden'); }
  }
  function updateControls() {
    const mode = phoneLive() ? 'gyro' : padOn ? 'stick' : solo?.active ? 'touch' : 'pc';
    if (document.body.dataset.controls === mode) return;
    document.body.dataset.controls = mode;
    $('sub').textContent = {pc:'鍵盤與滑鼠', stick:'手機觸控', gyro:'手機體感',touch:'觸控探索'}[mode];
    $('hint').textContent = {
      pc:'WASD 移動　左鍵連挖　右鍵鑿岩　F 帶路　E 站點　H 回村　G 指引',
      stick:'搖桿移動與轉向　對準閃光再按住揮鎬　長按回村',
      gyro:'搖桿移動　金色準星代表礦脈　走近岩壁輕揮　視角偏移時按歸零',
      touch:'拖曳畫面轉向　按住採礦'
    }[mode];
    renderPCPanel();
  }
  function stepGuide(dt) {
    if ((glintT -= dt) <= 0) { glintT = trip ? .18 : .45; updateGlints(); }
    for (const g of glints) if (g.visible) {
      const k = .55 + .45 * Math.sin(clock * 5 + g.userData.ph);
      const d = g.position.distanceTo(cam.position);
      g.scale.setScalar((.65 + .55 * k) * (g === glints[0] ? 1.18 : .82) * Math.max(.65, d / 9));
      g.material.opacity = .55 + .45 * k;
    }
    const stationGoal = goalStation(), stop = !!trip, mode = document.body.dataset.controls;
    const near = cross.classList.contains('hot') || (!!focus && target?.b === focus && target.d < 4.3);
    const action = stop ? '停止帶路' : stationGoal === 'forge' ? '去鍛造' : stationGoal ? '去賣礦' : '找礦';
    const key = mode === 'pc' ? 'F　' : '';
    let hint;
    if (stop) hint = focus ? '沿著礦燈前進　' + Math.ceil(target?.d || 0) + ' m' : '前往' + (trip.kind === 'sell' ? '收購站' : '鍛造坊');
    else if (clock < routeUntil) hint = routeMessage;
    else if (survey && near) hint = ORE[focus.t].name + (held ? '　連挖中' : '　可連挖或聽脈');
    else if (stationGoal) hint = key + action + (goal?.canSell ? '　礦石夠了' : '');
    else if (near && held) hint = '連挖中　放開停止';
    else if (near) hint = mode === 'gyro' ? (vr.reach?.glint ? '輕揮手機　或按住揮鎬' : '按住揮鎬　或靠近再輕揮') :
      mode === 'pc' ? '左鍵連挖　或按 Q 聽脈' : mode === 'touch' ? '按住連挖　或試試聽脈' : '按住揮鎬　或試試聽脈';
    else hint = key + '找礦　自動走到岩壁前';
    const state = survey ? {kind:'ore', title:'自由探勘 · '+ORE[focus.t].name,
      detail:'背包 '+bag[focus.t]+' 顆　市價 '+RULES.price[focus.t]+' 金／顆',progress:1} : Trail.task(goal, ME);
    if (trailStatus !== state.kind) { trailStatus = state.kind; glintT = 0; }
    Trail.draw(state, action, hint, near, stop, m => {
      if (padOn) net.send(m);
      solo?.update(action);
    });
    $('guide').classList.toggle('min', !!guideMin);
    const ar = $('arrow');
    if (!nearest || stationGoal || near || guideMin) { ar.classList.remove('on'); return; }
    const v = nearest.p.clone().project(cam), behind = v.z > 1;
    const x = behind ? -v.x : v.x, y = behind ? -v.y : v.y;
    const limit = Math.min(innerWidth, innerHeight)*.34;
    const sx = x*innerWidth/2, sy = y*innerHeight/2;
    const length = Math.hypot(sx,sy) || 1;
    const factor = behind ? limit/length : Math.min(1,limit/length);
    const atPoint = !behind && length < limit;
    ar.style.transform = `translate(${sx * factor}px, ${sy * factor}px) rotate(0)`;
    ar.querySelector('i').style.transform = `rotate(${atPoint ? 0 : Math.atan2(sy,sx)+Math.PI/2}rad)`;
    ar.querySelector('span').textContent = Math.round(nearest.d) + ' m';
    ar.classList.toggle('point', atPoint);
    ar.classList.add('on');
  }

  // ---- 回村：離村子遠的時候，螢幕邊緣有一個藍色箭頭指回村子（背包有礦時一直顯示）----
  function stepHomeArrow() {
    const ar = $('homeArrow'), d = Math.hypot(P.pos.x, P.pos.z - 9) + Math.abs(P.pos.y) * 0.5, has = bag.slice(1).some(n => n > 0);
    if (trip || focus || d < 10 || !(has || d > 40) || fui.step) { ar.classList.remove('on'); return; }
    const v = new T.Vector3(0, 1.5, 10).project(cam), behind = v.z > 1; let x = behind ? -v.x : v.x, y = behind ? -v.y : v.y; const L = Math.hypot(x, y) || 1;
    const onScreen = !behind && Math.abs(v.x) < 0.8 && Math.abs(v.y) < 0.8, R = Math.min(innerWidth, innerHeight) * 0.36, sx = onScreen ? v.x * innerWidth / 2 : x / L * R, sy = Math.min(innerHeight / 2 - 110, onScreen ? -v.y * innerHeight / 2 : -y / L * R);
    ar.style.transform = `translate(${sx}px, ${sy}px)`; ar.querySelector('i').style.transform = `rotate(${Math.atan2(sy, sx) + Math.PI / 2}rad)`;
    ar.querySelector('span').textContent = `村子・${d.toFixed(0)} m${has ? (padOn ? '・按住「回村」' : solo?.active ? '・回村' : '・H 回村') : ''}`; ar.classList.add('on');
  }
  // 村子的光柱：遠遠就看得到村子在哪
  function beacon(x, y, z, color) { const m = new T.Mesh(new T.CylinderGeometry(0.35, 0.6, 40, 12, 1, true), new T.MeshBasicMaterial({color, transparent:true, opacity:0.18, blending:T.AdditiveBlending, depthWrite:false, side:T.DoubleSide})); m.position.set(x, y + 20, z); scene.add(m); return m; }

  // ---- 全服共用的世界：種子＋挖掘紀錄（見 docs/protocol.md「世界」）----
  const WORLD_ID = ((new URLSearchParams(location.search).get('world')) || 'w1').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32) || 'w1';
  const WI = {online:false, conn:false, seed:0, n:0, mined:[0, 0, 0, 0, 0], players:0, applied:0};
  let digs, recent, ready = false, firstFailure = false, retryAvailable = false;
  const startedAt = performance.now();
  const pending = [];
  function boot(seed) {
    W = MineWorld.makeWorld(scene, {seed});
    buildStations();
    // 先補齊大廳周邊，避免第一幀看到區塊間的空隙。
    if (!WI.online) { P.pos.copy(Trail.landing(W)); W.stream(P.pos, 37); }
    renderWorld();
  }
  function applyLog(c, first, skip) {
    if (!WI.conn) { pending.push([c, first]); return; }
    for (let i = Math.max(0, WI.applied - first) * 6; i + 5 < c.length; i += 6) {
      const n = first + i / 6 + 1;
      if (!skip?.has(n)) W.restore({x:c[i], y:c[i+1], z:c[i+2]}, c[i+3], c[i+4], c[i+5]);
      WI.applied = n;
    }
  }
  function syncWorld() {
    if (WI.conn || !ready || !recent) return;
    const cold = !W;
    if (cold) boot(WI.seed);
    WI.conn = true;
    digs.reconcile(recent, (skip, saved) => {
      for (const [c, first] of pending) applyLog(c, first, skip);
      pending.length = 0;
      for (const m of saved) W.restore(m, m.R, m.pw, m.ry);
    }, cold);
    if (cold) { P.pos.copy(Trail.landing(W)); W.stream(P.pos, 37); }
    renderWorld();
    tellPhone();
    renderPCPanel();
  }
  const worldNet = Link.world(WORLD_ID, m => {
    if (m.t === 'world') {
      const seed = m.seed >>> 0;
      if (W && WI.online && seed !== WI.seed) { location.reload(); return; }   // 世界被換掉了
      if (W && !WI.online) {
        // 勿在單機試玩途中強制重載，也避免慢速握手反覆載入網頁。
        retryAvailable = true;
        worldNet.close();
        renderWorld();
        return;
      }
      if (!digs) {
        let store;
        try { store = window.sessionStorage; } catch {}
        digs = DigQueue.create(`digs:${WORLD_ID}:${seed}:${PID}`, store, m => worldNet.send(m), msg => toast(msg, 0xffb347));
      }
      WI.online = true; WI.seed = seed; WI.n = m.n; WI.mined = m.mined || WI.mined;
      worldNet.send({t:'hello', pid:PID, name:local.getItem('name') || ''});
      if (m.next) showRegion(m.next);
    }
    else if (m.t === 'me') {
      RULES = m.rules || RULES;
      setMe(m.me);
      if (m.rules) { recent = m.recent || []; syncWorld(); }
      if (m.msg) news(m.msg);
    }
    else if (m.t === 'market' || m.t === 'marketChanged') {
      if (m.me) setMe(m.me);
      Exchange.receive(m);
    }
    else if (m.t === 'sold') {
      const funding = goal?.canSell;
      setMe(m.me);
      if (m.err) toast(m.err, 0xff7a4a);
      else {
        // 剛湊足金幣才切回帶路。自由交易的玩家可以留在收購站繼續賣。
        if (funding && goal?.ready) act({a:'close'});
        toast(`賣出 ${m.n} 顆${ORE[m.ore].name}，入帳 ${m.gold} 金幣`, 0xffe7a8);
        sfx('ore'); bigText('＋' + m.gold + ' 金');
      }
    }
    else if (m.t === 'blown') { setMe(m.me); dust = null; $('dust').classList.add('hidden'); if (m.ok) { toast(`吹乾淨了！${ORE[m.ore || 1].name} +1`, ORE[m.ore || 1].hex); sfx('ore'); } else toast('岩灰沒吹掉，這顆就算了', 0x8fa6c4); }
    else if (m.t === 'forged') onForged(m);
    else if (m.t === 'news') news(m.txt);
    else if (m.t === 'region') showRegion(m.next);
    else if (m.t === 'pos') onPos(m);
    else if (m.t === 'gone') removeMiner(m.id);
    else if (m.t === 'log' && Array.isArray(m.c)) applyLog(m.c, m.page * 1500);
    else if (m.t === 'ready') { ready = true; syncWorld(); }
    else if (m.t === 'carve' && Array.isArray(m.c)) {
      applyLog(m.c, m.n - 1);
      WI.n = m.n; WI.mined = m.mined || WI.mined; renderWorld();
    }
    else if (m.t === 'reject') { digs.reject(m.op, m.reason); renderWorld(); }
    else if (m.t === 'ack') {
      digs.ack(m.op);
      WI.n = Math.max(WI.n, m.n); WI.applied = Math.max(WI.applied, m.n);
      WI.mined = m.mined || WI.mined; renderWorld();
      if (m.me) setMe(m.me);
      if (m.got && !m.duplicate) credit(m.got);
      if (m.dust && padOn && !dust) startDust(m.dust.t, m.dust.id);
    }
    else if (m.t === 'players') { if (m.n > WI.players) { lastPos = ''; posT = 0; posBeat = 0; } WI.players = m.n; renderWorld(); }   // 有人新進來：馬上報一次位置，他才看得到你
  }, st => {
    if (st === 'open') return;
    WI.players = 0; WI.conn = false;
    if (Exchange.active || Village.active) {
      Exchange.close(); Village.close();
      toast('與礦村失去連線，恢復後請核對帳本',0xffb347);
    }
    ready = false; recent = null; pending.length = 0; digs?.pause();
    if (!W) {
      firstFailure = true;
      WI.online = false;
      digs = null;
      if (performance.now() - startedAt >= 5000) offlineTrial();
    }
    for (const id of others.keys()) removeMiner(id);
    forgeRequest = null;
    if (fui.step) { closeForge(); toast('連線中斷，重新連線後可在鍛造坊繼續', 0xffb347); }
    renderWorld(); renderPCPanel(); tellPhone();
  });
  function offlineTrial() {
    if (W) return;
    let seed = +local.getItem('offline-seed') >>> 0;
    if (!seed) {
      seed = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
      local.setItem('offline-seed', seed);
    }
    WI.online = false; WI.seed = seed;
    boot(seed);
  }
  // 只在初次握手確實失敗時提供單機試玩。單純慢速連線仍等候世界紀錄。
  setTimeout(() => { if (firstFailure && !WI.online && !worldNet.alive) offlineTrial(); }, 5000);
  setTimeout(() => {
    if (W) return;
    worldNet.close();
    offlineTrial();
  }, 45000);
  $('world').onclick = () => { if (W && !WI.online) location.reload(); };
  // 斷線時挖的先排隊，連回來再送（不然自己這邊挖了、伺服器和別人那邊沒有，礦坑會對不起來）
  function shareCarve(c, R, pw, ry) {
    if (!WI.online) return;
    digs.add({x:c.x, y:c.y, z:c.z, R, pw, ry});
    renderWorld();
  }
  function showRegion(next) { const el = $('region'); el.textContent = `新礦區「${next}」已開放・點此前往`; el.classList.remove('hidden'); REGION = next; tellPhone(); }
  let REGION = null;
  function goRegion() {
    if (!REGION) return;
    const url = new URL(location.href);
    url.searchParams.set('world', REGION);
    location.assign(url);
  }
  $('region').onclick = goRegion;
  function renderWorld() {
    const el = $('world'); if (!el) return;
    const total = WI.mined.slice(1).reduce((a, b) => a + b, 0);
    el.textContent = WI.online && WI.conn === false ? '和世界伺服器斷線了，重新連線中…（挖的會先記著）' : WI.online ? `世界 ${WORLD_ID}・線上 ${WI.players} 台・全服 ${WI.n} 鎬・已挖出 ${Math.floor(total / 2)} 塊礦` : (W ? '單機（連不到世界伺服器，挖掘不會保存）' : '連線到世界…');
    if (W && !WI.online) el.textContent = solo?.active ? '離線試玩・不存檔・點此重試' : retryAvailable ? '單機試玩・按 R 回到線上（試玩不存檔）' : '單機試玩・進度不保存・R 重試';
    if (digs?.length) el.textContent += `・待同步 ${digs.length}`;
    if (WI.online && !WI.conn && !W) el.textContent = '載入礦區紀錄…';
    el.className = 'chip' + (WI.conn ? ' ok' : W && !WI.online ? ' retry' : '');
  }
  renderWorld();


  // ================= 經濟、站點、鍛造、多人（伺服器決定結果：worker/game.js） =================
  // 玩家身分：先用這台電腦記住（docs/decisions/0006）
  const PID = (() => { let p = local.getItem('pid'); if (!/^[a-z0-9]{16}$/.test(p || '')) { p = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join(''); if (!local.setItem('pid', p)) setTimeout(() => toast('瀏覽器禁止儲存，關閉後將無法找回背包', 0xffb347), 1500); } return p; })();
  let ME = null, RULES = null;
  const DEF_STATS = {tier:0, power:1, sharp:0, luck:0, wide:0, need:[0, 0, 0, 2, 3]};
  const stats = () => (ME && ME.stats) || DEF_STATS;
  function setMe(me) {
    if (!me) return;
    // A recrafted pick may keep its tier and quality but have a new cut and imprint.
    const changed = !ME || ME.forged !== me.forged || ME.pick.tier !== me.pick.tier || ME.pick.q !== me.pick.q;
    ME = me;
    if (changed && Grotto.setPick) { Grotto.setPick(body, me.pick); findTip(); }
    Exchange.update(me);
    Village.update(me,RULES);
    goal = Panel.goal(me, RULES);
    if (focus && !survey && goalStation()) {
      cancelTrip(); holdMine(false);
    }
    for (let t = 1; t <= 4; t++) bag[t] = me.ore[t]; renderBag();
    setTimeout(renderPCPanel); $('gold').textContent = me.gold; $('frag').textContent = me.frag ? `碎片 ${me.frag}` : ''; $('pickName').textContent = `${me.pick.name}${me.pick.sigil?' · '+Panel.sigils[me.pick.sigil][0]:''}・力量 ${me.stats.power.toFixed(2)}`;
    tellPhone();
  }
  function tellPhone() { net && padOn && net.send({t:'me', me:ME && {...ME, pid:undefined}, rules:RULES, station:WI.conn && (panelOpen || fui.step) ? station.kind : null, forge:fui.step, region:REGION}); }   // 面板關掉（離開／Esc）時手機也收起來
  function news(txt) { const d = document.createElement('div'); d.textContent = txt; $('news').appendChild(d); setTimeout(() => d.remove(), 6200); }

  // ---- 站點：大廳裡的收購站和鍛造坊（暫用簡單模型，正式模型由 3D 美術做，見 docs/art-style/town-brief.md）----
  const STATIONS = [
    {kind:'sell', name:'收購站', x:-4, z:10.5, color:0xd9a441, tip:'賣出餘礦換金幣'},
    {kind:'forge', name:'鍛造坊', x:4, z:10.5, color:0xff7a3d, tip:'選鋼胚打造新鎬'},
  ];
  function groundAt(x, z) { for (let y = 4; y > W.YB; y -= 0.05) if (W.sample(x, y, z) > 0.02) return y; return 0; }
  function label(txt, color) { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d'); g.font = '700 34px system-ui'; g.textAlign = 'center'; g.fillStyle = 'rgba(12,16,24,.75)'; g.fillRect(0, 6, 256, 52); g.fillStyle = color; g.fillText(txt, 128, 44);
    const s = new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(c), depthWrite:false})); s.scale.set(1.6, 0.4, 1); return s; }
  function buildStations() {
    for (const st of STATIONS) {
      const y = groundAt(st.x, st.z), g = new T.Group(); g.position.set(st.x, y, st.z); st.y = y;
      const wood = new T.MeshStandardMaterial({color:0x7a5235, roughness:0.9}), metal = new T.MeshStandardMaterial({color:0x5d646b, roughness:0.5, metalness:0.6});
      // 美術接口：3D 美術（Codex）在 grotto.js 提供 Grotto.station(kind) 就用正式模型（原點在地面，含招牌和火光），沒有才用下面的暫代模型
      const art = Grotto.station ? Grotto.station(st.kind) : null;
      if (art) { g.add(art); st.fire = art.getObjectByName('fire') || null; st.light = art.getObjectByName('fireLight') || null; }
      else if (st.kind === 'sell') {
        const desk = new T.Mesh(new T.BoxGeometry(1.8, 0.9, 0.7), wood); desk.position.y = 0.45; g.add(desk);
        const scale = new T.Mesh(new T.CylinderGeometry(0.22, 0.22, 0.04, 16), metal); scale.position.set(0.4, 0.95, 0); g.add(scale);
        for (let i = 0; i < 4; i++) { const ore = new T.Mesh(new T.OctahedronGeometry(0.1), new T.MeshStandardMaterial({color:ORE[i + 1].hex, emissive:ORE[i + 1].hex, emissiveIntensity:0.6})); ore.position.set(-0.6 + i * 0.22, 0.98, 0.1); g.add(ore); }
      } else {
        const anvil = new T.Mesh(new T.BoxGeometry(0.8, 0.35, 0.36), metal); anvil.position.y = 0.75; g.add(anvil);
        const foot = new T.Mesh(new T.BoxGeometry(0.4, 0.6, 0.3), metal); foot.position.y = 0.3; g.add(foot);
        const fur = new T.Mesh(new T.CylinderGeometry(0.55, 0.7, 1.3, 12), new T.MeshStandardMaterial({color:0x4a3a32, roughness:1})); fur.position.set(-1.1, 0.65, -0.3); g.add(fur);
        const fire = new T.Mesh(new T.SphereGeometry(0.28, 12, 8), new T.MeshBasicMaterial({color:0xff8a3d})); fire.position.set(-1.1, 1.05, 0.05); g.add(fire); st.fire = fire;
        const light = new T.PointLight(0xff8a3d, 1.6, 7); light.position.set(-1.0, 1.4, 0.3); g.add(light); st.light = light;
      }
      if (!art) { const post = new T.Mesh(new T.CylinderGeometry(0.04, 0.04, 2.2, 6), wood); post.position.set(0.9, 1.1, -0.3); g.add(post);
        const sign = label(st.name, '#' + st.color.toString(16).padStart(6, '0')); sign.position.set(0.9, 2.35, -0.3); g.add(sign); }
      scene.add(g); st.g = g; st.beacon = beacon(st.x, y, st.z, st.color);
    }
  }
  const station = {kind:null}; let panelOpen = true;
  // 電腦這邊也有一樣的站點面板（滑鼠點），沒手機、手機沒陀螺儀都能交易、鍛造；E 開關、Esc 關
  function renderPCPanel() {
    const el = $('pcPanel'); if (!el) return;
    const m = {me:ME, rules:RULES, station:station.kind, forge:fui.step, region:null};
    const h = WI.conn && station.kind && (panelOpen || fui.step) ? Panel.html(m, document.body.dataset.controls || 'pc') : '';
    if (h !== el._h) {
      releasePanelHold();
      el._h = h;
      Panel.replace(el, h);
    }
    el.classList.toggle('hidden', !h);
  }
  const releasePanelHold = Panel.bind($('pcPanel'), m => act(m));
  $('forgeX').onclick = () => act({a:'pause'});
  function stepStations(dt) {
    let near = null;
    for (const st of STATIONS) { if (!st.g) continue; if (st.fire) st.fire.scale.setScalar(1 + Math.sin(clock * 9) * 0.08); if (st.light) st.light.intensity = 1.4 + Math.sin(clock * 13) * 0.25;
      if (Math.hypot(P.pos.x - st.x, P.pos.z - st.z) < 2.6 && Math.abs(P.pos.y - st.y) < 2) near = st; }
    const kind = near ? near.kind : null;
    if (kind !== station.kind) { station.kind = kind; panelOpen = !trip && !focus && !held; const el = $('station');
      if (near) { el.innerHTML = `${near.name}<small>${near.tip}${padOn ? '' : '　E 開啟'}</small>`; el.classList.remove('hidden'); } else el.classList.add('hidden');
      if (!near && fui.step) toast('離開鍛造坊：鍛造先暫停，回來可以繼續', 0xffb347), closeForge();
      tellPhone(); renderPCPanel(); }
  }

  // ---- 手機面板的動作 → 世界伺服器 ----
  function act(m) {
    // 不用連線也能做的：關面板、暫停鍛造、錘一下、按住淬火
    if (m.a === 'guideOre') { guideOre(); return; }
    if (m.a === 'listen') { listen(); return; }
    if (m.a === 'market' && station.kind==='sell') { openMarket(); return; }
    if (m.a === 'mineOn' || m.a === 'mineOff') { holdMine(m.a === 'mineOn', true); return; }
    if (m.a === 'close') { panelOpen = false; renderPCPanel(); tellPhone(); return; }
    if (m.a === 'pause') { if (fui.step) { closeForge(); toast('鍛造暫停：回到鍛造坊按「繼續鍛造」', 0xffb347); } return; }
    if (m.a === 'hammer') { if (fui.step === 'hammer') forgeGesture({s:0.65}); return; }
    if (m.a === 'holdOn' || m.a === 'holdOff') { ctl.holdBtn = m.a === 'holdOn'; return; }
    if (!WI.conn) { toast('連不到世界伺服器，現在不能交易', 0xff7a4a); return; }
    if (m.a === 'sell' && station.kind === 'sell') worldNet.send({t:'sell', ore:m.ore, n:m.n});
    else if (station.kind !== 'forge') toast('要站在鍛造坊旁邊', 0xffb347);
    else if (forgeRequest) toast('等候鍛造結果…', 0xffd678);
    else if (m.a === 'forgeStart' && !fui.step && !ME?.forge) requestForge('start', {mat:m.mat, sigil:m.sigil});
    else if (m.a === 'forgeResume' && !fui.step && ME?.forge) openForge(ME.forge.step);
    else if (m.a === 'quench' && fui.step === 'hammer' && !fui.state.boom && ME?.forge) openForge('quench');
    else if (m.a === 'abort' && ME?.forge) requestForge('abort');
  }

  // ---- 鍛造：大螢幕疊層（web/js/forgeui.js），結果由伺服器擲骰 ----
  // 美術接口：web/js/forge3d.js 定義 ForgeScene（同樣的介面）就用 3D 鍛造畫面
  const fui = (window.ForgeScene || ForgeUI).make($('forgeCv')); let fq0 = new T.Quaternion();
  let forgeRequest = null, boomTimer;
  function requestForge(a, data = {}) {
    if (forgeRequest || !WI.conn) return;
    if (worldNet.send({t:'forge', a, ...data})) forgeRequest = a;
    else if (fui.step) closeForge();
  }
  function openForge(step) {
    const f = ME?.forge;
    clearTimeout(boomTimer);
    resetKeys(); stopMotion(); swing = null; padEpoch++;
    document.body.classList.add('forging');
    fui.begin(step, {pace:'quick', trace:f?.trace, ...(step === 'hammer' && f ? {q:f.q, fail:f.fail, cost:f.cost} : {})});
    fq0.copy(aim.tq);
    ctl.steer = ctl.press = 0;
    $('forgeX').classList.add('on');
    sizeCanvas();
    if (document.pointerLockElement) document.exitPointerLock();
    tellPhone(); renderPCPanel();
  }
  function closeForge() {
    clearTimeout(boomTimer);
    fui.close();
    $('forgeX').classList.remove('on');
    document.body.classList.remove('forging');
    sizeCanvas();
    resetKeys(); stopMotion();
    ctl.steer = ctl.press = 0;
    tellPhone(); renderPCPanel();
  }
  // 鍛造的輸入：手機有陀螺儀就用手機姿態；沒有（手機沒陀螺儀、或用鍵盤滑鼠）就用搖桿／按鍵／滑鼠合成同樣的轉動
  const ctl = {steer:0, press:0, holdBtn:false, mouse:null, mouseDown:false};
  function forgeRel(dt) {
    if (fui.step === 'quench' && (ctl.holdBtn || P.keys.Space || ctl.mouseDown)) return {yaw:0, pitch:-1.3, roll:0};
    if (phoneLive()) { const r = fq0.clone().invert().multiply(aim.tq), e = new T.Euler().setFromQuaternion(r, 'YXZ'); return {yaw:e.y, pitch:e.x, roll:e.z}; }
    const k = P.keys, key = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    const steerT = key || ctl.stickX || ctl.mouse || 0, pressT = Math.max(k.KeyW || k.ArrowUp || ctl.mouseDown ? 1 : 0, Math.max(0, ctl.stickY || 0));
    const slide = fui.step === 'edge' && (key || (!padOn && ctl.mouse == null));
    if (slide) {
      ctl.mouse = null;
      ctl.steer = Math.max(-.75, Math.min(.75, ctl.steer + key * dt * .75));
    } else ctl.steer += (steerT - ctl.steer) * (1 - Math.exp(-12 * dt));
    ctl.press += (pressT - ctl.press) * (1 - Math.exp(-17 * dt));
    const hold = ctl.holdBtn || k.Space || ctl.mouseDown;
    return {yaw:-ctl.steer * 0.45, pitch:fui.step === 'quench' ? (hold ? -1.3 : 0) : -ctl.press * 0.5, roll:-ctl.steer * 0.55};
  }
  function stepForge(dt) {
    fui.input({rel:forgeRel(dt)});
    { const st = fui.state; if (st && st.step === 'cut' && !st.done) grindSound(0.8, 0.6 + Math.abs(st.dev || 0) * 6); else if (st && st.step === 'edge' && !st.done) grindSound(st.press || 0, 0.4 + (st.heat || 0)); else if (st && st.step === 'quench' && st.still > 0) grindSound(0.5, 1.6); else grindSound(0); }
    const ev = fui.frame(dt); if (!ev) return;
    if (ev.step === 'cut') requestForge('cut', {acc:ev.acc, notch:ev.notch, trace:ev.trace});
    else if (ev.step === 'edge') requestForge('edge', {acc:ev.acc, cracks:ev.cracks});
    else if (ev.step === 'quench') requestForge('quench');
  }
  function forgeGesture(m) {
    if (!WI.conn || forgeRequest || fui.step !== 'hammer' || fui.state.boom) return;
    const f = ME?.forge;
    if (f?.cost && (ME.gold < f.cost.gold || ME.ore[f.mat] < f.cost.ore)) {
      toast('材料不足，選擇淬火就能完成這把鎬', 0xffd678);
      return;
    }
    const ev = fui.input({gesture:{s:+m.s || 0.7}});
    if (ev?.step === 'hammer') {
      requestForge('hammer', {prec:ev.prec}); sfx('hit', 0.9); shake = 0.05;
    }
  }
  function onForged(m) {
    forgeRequest = null;
    const former = ME?.stats?.power;
    setMe(m.me);
    if (m.err) {
      toast(m.err, 0xff7a4a);
      if (m.a === 'hammer' && fui.step === 'hammer' && ME?.forge?.step === 'hammer') fui.result({});
      else if (fui.step) closeForge();
      return;
    }
    // 回覆可能在暫停或離開工坊後才抵達。保留伺服器結果，避免自動重開操作。
    if (m.a === 'start' && (station.kind !== 'forge' || !panelOpen || menuOpen())) return;
    if (['cut','edge','hammer'].includes(m.a) && fui.step !== m.a) return;
    if (m.a === 'start') { toast(`開始鍛造：${RULES ? RULES.material[m.me.forge.mat].name : ''}${m.frag ? `（碎片抵了 ${m.frag} 金幣）` : ''}`, 0xffd678); openForge('cut'); }
    else if (m.a === 'cut') { toast(`輪廓切好了：精準 ${Math.round(m.cut * 100)}%`, 0xffd678); openForge('edge'); }
    else if (m.a === 'edge') { toast(`開刃完成：${Math.round(m.edge * 100)}%`, 0xffd678); openForge('hammer'); }
    else if (m.a === 'hammer') { fui.result(m);
      if (m.boom) { sfx('clank'); shake = 0.2; toast(`💥 爆炸了！退回碎片 ${m.frag}`, 0xff7a4a); boomTimer = setTimeout(closeForge, 1800); }
      else { sfx('ore'); toast(`+${m.q}・${m.attrName || ''} +1　下一錘爆炸機率 ${Math.round(m.next * 100)}%`, 0xffe7a8); } }
    else if (m.a === 'quench') {
      panelOpen = false; closeForge(); sfx('ore');
      const power = m.stats.power.toFixed(2);
      const delta = former ? Math.round((m.stats.power/former - 1)*100) : 0;
      toast(`已裝備${m.pick.name}　力量 ${power}${delta > 0 ? '（＋' + delta + '%）' : ''}`, 0xffe7a8);
      bigText((Panel.sigils[m.pick.sigil]?.[0] || '獲得') + ' · ' + m.pick.name);
    }
    else if (m.a === 'abort') { closeForge(); toast(`放棄鍛造，退回碎片 ${m.frag}`, 0xffb347); }
    tellPhone();
  }
  let loot = [0,0,0,0,0], lastLoot = -Infinity, hideLoot;
  function credit(got) {
    if (!got.some(Boolean)) return;
    const now = performance.now();
    if (now - lastLoot > 2400) loot.fill(0);
    got.forEach((n,t) => loot[t] += n);
    // 一次揮鎬可能分成多筆回執。只為同一批收穫敲一次音，連挖時隨數量升高。
    const total = loot.reduce((sum,n) => sum + n, 0);
    if (now - lastLoot > 90) sfx('collect', [523,659,784,1047,1319][Math.min(4,Math.floor(total/3))]);
    lastLoot = now;
    const badge = $('haul');
    badge.textContent = loot.map((n,i) => n ? ORE[i].name + '  +' + n : '').filter(Boolean).join('　');
    badge.classList.remove('pop'); void badge.offsetWidth; badge.classList.add('pop');
    clearTimeout(hideLoot); hideLoot = setTimeout(() => badge.classList.remove('pop'), 2100);
  }
  function bigText(t) { const big = $('bigHit'); big.textContent = t; big.classList.remove('on'); void big.offsetWidth; big.classList.add('on'); }

  // ---- 多人：別人的位置、名字、手上的鎬 ----
  const others = new Map(), TIER_COLOR = [0x9aa3ab, 0x3ee8ff, 0x5dff9a, 0xffa63e, 0xff4fd8];
  function avatar(name, id, tier = 0) {
    // 美術接口：有 Grotto.miner(name, tier) 就用正式礦工（回傳 {group, arm, setTier?}；arm＝右手轉軸，揮鎬時繞 x 轉）
    if (Grotto.miner) { const m = Grotto.miner(name, tier), tag = label(name, '#fff3cf'); tag.position.y = 2.1; tag.scale.set(1.2, 0.3, 1); m.group.add(tag); scene.add(m.group);
      return {g:m.group, arm:m.arm, setTier:m.setTier, tag, at:new T.Vector3(), yaw:0, seen:0, sw:0, name}; }
    const g = new T.Group(); let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const cloth = new T.MeshStandardMaterial({color:new T.Color().setHSL((h % 360) / 360, 0.45, 0.45), roughness:0.9}), skin = new T.MeshStandardMaterial({color:0xc58c62, roughness:0.8});
    const body = new T.Mesh(new T.CylinderGeometry(0.26, 0.3, 1.1, 10), cloth); body.position.y = 0.85; g.add(body);
    const head = new T.Mesh(new T.SphereGeometry(0.2, 12, 10), skin); head.position.y = 1.58; g.add(head);
    const arm = new T.Group(); arm.position.set(0.3, 1.3, 0); g.add(arm);
    const handle = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, 0.9, 6), new T.MeshStandardMaterial({color:0x7a5235})); handle.position.set(0, 0.2, -0.3); handle.rotation.x = 1.2; arm.add(handle);
    const headM = new T.Mesh(new T.BoxGeometry(0.5, 0.06, 0.08), new T.MeshStandardMaterial({color:0x9aa3ab, metalness:0.6, roughness:0.4})); headM.position.set(0, 0.6, -0.48); arm.add(headM);
    const tag = label(name, '#fff3cf'); tag.position.y = 2.1; tag.scale.set(1.2, 0.3, 1); g.add(tag);
    scene.add(g); return {g, arm, headM, tag, at:new T.Vector3(), yaw:0, seen:0, sw:0, name};
  }
  function onPos(m) {
    if (m.id === PID) return; let o = others.get(m.id);
    if (!o) { o = avatar(m.name, m.id, m.tier || 0); others.set(m.id, o); o.g.position.set(m.x, m.y, m.z); news(`👋 ${m.name} 進到礦坑了`); }
    o.at.set(m.x, m.y, m.z); o.yaw = m.yaw; o.seen = performance.now(); if (m.sw) o.sw = 1; if ((m.tier || 0) !== o.tier) { o.tier = m.tier || 0; if (o.setTier) o.setTier(o.tier); else if (o.headM) o.headM.material.color.setHex(TIER_COLOR[o.tier]); }
  }
  function removeMiner(id) {
    const o = others.get(id);
    if (!o) return;
    scene.remove(o.g);
    o.tag.material.map.dispose();
    o.tag.material.dispose();
    others.delete(id);
  }
  // 每位礦工含工具和名稱會多三次繪製。優先顯示面前最近的四位，仍接收所有人的位置。
  const crowd = [];
  function stepOthers(dt) {
    const now = performance.now();
    const dx = -Math.sin(P.yaw), dz = -Math.cos(P.yaw);
    crowd.length = 0;
    for (const [id, o] of others) {
      if (now - o.seen > 8000) { removeMiner(id); continue; }
      const x = o.at.x - P.pos.x, z = o.at.z - P.pos.z;
      o.distance = x*x + z*z;
      o.shown = o.g.visible; o.g.visible = false;
      if (o.distance < 24*24 && x*dx + z*dz >= -1) crowd.push(o);
      o.sw = Math.max(0, o.sw - dt * 3);
    }
    if (crowd.length > 4) crowd.sort((a,b) => a.distance - b.distance);
    for (let i = 0; i < Math.min(crowd.length, 4); i++) {
      const o = crowd[i];
      if (!o.shown) o.g.position.copy(o.at);
      o.g.visible = true;
      o.g.position.lerp(o.at, 1 - Math.pow(0.002, dt));
      const dy = o.yaw - o.g.rotation.y;
      o.g.rotation.y += Math.atan2(Math.sin(dy), Math.cos(dy)) * Math.min(1, dt * 10);
      o.arm.rotation.x = -Math.sin(o.sw * Math.PI) * 1.4;
    }
  }
  let posT = 0, lastPos = '', mySwing = 0, posBeat = 0;
  function sendPos(dt) {
    if (!WI.conn || (posT -= dt) > 0) return; posT = 0.15;
    const k = [P.pos.x, P.pos.y, P.pos.z, P.yaw].map(v => v.toFixed(2)).join() + (mySwing ? 's' : '');
    posBeat -= 0.15; if (k === lastPos && posBeat > 0) return; lastPos = k; posBeat = 2;   // 站著不動也每 2 秒報一次
    worldNet.send({t:'pos', x:P.pos.x, y:P.pos.y, z:P.pos.z, yaw:P.yaw, sw:mySwing, tier:stats().tier}); mySwing = 0;
  }

  // ---- 主迴圈 ----
  const cross = $('cross'), depth = $('depth');
  let clock = 0, last = performance.now(), fixedT = null, lastPaint = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; clock += dt;
    if (!W) { renderer.render(scene, cam); if (fixedT === null) requestAnimationFrame(frame); return; }
    if (moveExpiry && now > moveExpiry) { moveExpiry = 0; stopMotion(); }
    adaptResolution(now);
    updateControls();
    if (lookTarget) { const k = 1 - Math.pow(0.0005, dt); let dy = lookTarget.yaw - P.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); P.yaw += dy * k; P.pitch += (lookTarget.pitch - P.pitch) * k; }
    // 頓幀：命中瞬間世界幾乎停住一下（鏡頭照樣震），打到硬東西的「卡」感
    const sdt = hitStop > 0 ? dt * 0.06 : dt; hitStop = Math.max(0, hitStop - dt);
    P.lock = !!fui.step || overlayOpen();
    if (P.lock) { P.move = P.turn = 0; }
    else {
      stepTrip(dt);
      if (!trip) { stepAim(dt); repeatMine(); }
    }   // 鍛造時畫面不動，手機的轉動都拿去鍛造
    if (fui.step) {
      stepForge(dt); sendPos(dt);
      renderer.info.reset();
      if (Grotto.renderBench(renderer)) {
        if (fixedT === null) requestAnimationFrame(frame);
        return;
      }
    } else grindSound(0);
    physics(sdt); W.stream(P.pos, 2);
    stepStations(dt); stepOthers(dt); sendPos(dt); stepHomeArrow();
    // 腳步聲：走過約 0.75 m 一步，速度越快越大聲
    { const hs = P.hv ? Math.hypot(P.hv.x, P.hv.z) : 0; if (P.ground && hs > 0.5) { P.stepAcc = (P.stepAcc || 0) + hs * dt; if (P.stepAcc > 0.75) { P.stepAcc = 0; sfx('step', Math.min(1, hs / 4.2)); } } }
    shake *= Math.pow(0.002, dt); kick *= Math.pow(0.0008, dt); push *= Math.pow(0.0004, dt);
    eyeY = eyeY === null ? P.pos.y : eyeY + (P.pos.y - eyeY) * Math.min(1, dt * 14);
    cam.position.set(P.pos.x + (Math.random() - 0.5) * shake, eyeY + EYE + (Math.random() - 0.5) * shake, P.pos.z).addScaledVector(pushDir, push);   // 命中時鏡頭往前一頓
    cam.rotation.set(0, 0, 0); cam.rotateY(P.yaw); cam.rotateX(P.pitch - kick);   // 往下點一下頭
    animPick(sdt, clock); stepBits(sdt);
    // 孢子：在玩家周圍 9 公尺的盒子裡飄，超出就換到另一邊
    for (let i = 0; i < SPORES; i++) { const s = sporeSeed[i], o = i * 3;
      let x = sporeP[o], y = sporeP[o + 1], z = sporeP[o + 2];
      if (!x && !y && !z || Math.abs(x - P.pos.x) > 9 || Math.abs(z - P.pos.z) > 9 || Math.abs(y - P.pos.y - 2) > 5) { x = P.pos.x + (Math.random() - 0.5) * 18; y = P.pos.y + Math.random() * 7 - 1; z = P.pos.z + (Math.random() - 0.5) * 18; }
      sporeP[o] = x + Math.sin(clock * 0.3 + s) * 0.004; sporeP[o + 1] = y + 0.12 * dt; sporeP[o + 2] = z + Math.cos(clock * 0.27 + s) * 0.004; }
    sporeG.attributes.position.needsUpdate = true;
    // 準星：前方有沒有岩面可以挖
    const eye = cam.getWorldPosition(new T.Vector3());
    let target;
    if (phoneLive() && !fui.step && !held && !trip) {   // VR：準星＝劈下去鎬尖會碰到的地方；金色＝會打到礦；淡＝搆不到
      stepReach(dt); const R = vr.reach;
      if (R) { const sp = R.p.clone().project(cam); cross.style.left = ((sp.x + 1) / 2 * 100) + '%'; cross.style.top = ((1 - sp.y) / 2 * 100) + '%'; target = R.glint ? 'hot' : ''; }
      else { cross.style.left = '50%'; cross.style.top = '50%'; target = 'far'; }
    } else { cross.style.left = '50%'; cross.style.top = '50%'; const h = W.raycast(eye, aimDir(), 4.2), onGlint = !!snapGlint(eye, aimDir()); target = onGlint ? 'hot' : h ? '' : 'far'; }
    if (cross.className !== target) cross.className = target;
    stepGuide(dt);
    const label = `深度 ${Math.max(0, -P.pos.y).toFixed(0)} m・離大廳 ${Math.hypot(P.pos.x, P.pos.z).toFixed(0)} m`;
    if (depth.textContent !== label) depth.textContent = label;
    // Keep simulation and sockets live, but save GPU time behind the ledger.
    if (measuring || fixedT !== null || !(Village.active || Exchange.active) || now - lastPaint >= 160) {
      lastPaint = now;
      renderer.info.reset();
      renderer.render(scene, cam);
      if (arriving) {
        document.documentElement.classList.remove('arriving');
        arriving = false;
      }
    }
    if (fixedT === null) requestAnimationFrame(frame);
  }
  // Count the whole scene once per frame.
  renderer.info.autoReset = false;
  async function benchmark(ms=10000) {
    await forge;
    const tick = () => new Promise(requestAnimationFrame);
    while (!W) await tick();
    await Grotto.ready();
    if (!fui.step) while (W.stream(P.pos, 4) > 4) await tick();
    measuring = true;
    for (let i=0;i<4;i++) await tick();
    const start=await tick();
    const intervals=[];
    let frames=0, now=start, triangles=0, calls=0, peakTriangles=0, peakCalls=0;
    do {
      const prev=now;
      now=await tick(); frames++; intervals.push(now-prev);
      const r=renderer.info.render;
      peakTriangles=Math.max(peakTriangles,r.triangles); peakCalls=Math.max(peakCalls,r.calls);
      triangles+=r.triangles; calls+=r.calls;
    } while (now-start<ms);
    measuring = false;
    intervals.sort((a,b)=>a-b);
    return {seed:WI.seed, width:renderer.domElement.width, height:renderer.domElement.height,
      frames, ms:Math.round(now-start), fps:+(1000*frames/(now-start)).toFixed(2),
      p95ms:+intervals[Math.ceil(frames*.95)-1].toFixed(1), worstMs:+intervals[frames-1].toFixed(1),
      peakTriangles, peakCalls, triangles:Math.round(triangles/frames), calls:Math.round(calls/frames)};
  }
  let arriving = new URLSearchParams(location.search).get('enter')==='world';
  if (arriving) showPair(false);
  requestAnimationFrame(frame);

  window.__game = {get focused() {return !!focus;}, get mining() {return held;}, get guiding() { return trip?.kind || null; }, get goal() { return goal; }, testHit:() => net.send({t:'hit', ore:0, s:0.8}), get reach() { return vr.reach ? {glint:vr.reach.glint, d:+vr.reach.p.distanceTo(cam.position).toFixed(2), p:vr.reach.p.toArray(), deg:vr.reach.deg} : null; }, tipAt:(q) => tipWorld(new T.Quaternion(...q)).toArray(), get me() { return ME; }, get pending() { return digs?.length || 0; }, devGive:(ore, gold) => worldNet.send({t:'dev-give', ore, gold}), devDust:t => worldNet.send({t:'dev-dust', ore:t}), get fuiPhase() { return fui.state && fui.state.step === 'hammer' && !fui.state.wait ? fui.state.phase : null; }, get station() { return station.kind; }, get forgeStep() { return fui.step; }, get others() { return others.size; }, act:m => act(m), get hot() { return $('cross').classList.contains('hot'); }, P, aim, startDust:t => startDust(t), glints, get nearest() { return nearest; }, forge, benchmark, get stats() { return {...renderer.info.render}; }, get W() { return W; }, WI, bag, swing:(k = 'swing', d = 'down', s = 0.8) => startSwing(k, d, s), msg:onMsg, get padOn() { return padOn; }, code, render:() => { fixedT = 1; frame(last + 16); }};
})();
