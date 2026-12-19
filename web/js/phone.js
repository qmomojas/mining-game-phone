// 手機搖桿：讀動作感測 → 辨識手勢 → 用 WebSocket 傳給電腦螢幕。
// 送出：look（瞄準方向）、move（按住前進/後退）、g（手勢）、rec（錄到的原始感測，調手感用）
// 收到：hit（挖到東西 → 震動＋提示）、peer（螢幕在不在）
(() => {
  const $ = id => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  $('code').value = (qs.get('room') || localStorage.getItem('room') || '').toUpperCase();
  let net = null, det = new Gesture.GestureDetector(), mode = 'mine';
  let screenOn = false, yaw0 = null, pitch0 = 0, lastLook = 0, freezeUntil = 0, dragYaw = 0, dragPitch = 0;
  let orient = {a:0, b:0, g:0, ok:false}, rec = null, gyroAim = localStorage.getItem('gyroAim') === '1';
  const ORE = {1:'銅頁石', 2:'翠晶', 3:'熔晶', 4:'虹晶'};

  $('go').onclick = async () => {
    const code = $('code').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,8}$/.test(code)) { $('why').textContent = '請輸入電腦畫面上的 4 碼房間碼'; return; }
    // iOS 13+：一定要在點擊裡要權限
    let denied = false;
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && DeviceMotionEvent.requestPermission) {
        const r = await DeviceMotionEvent.requestPermission(); if (r === 'denied') denied = true;
        if (DeviceOrientationEvent.requestPermission) await DeviceOrientationEvent.requestPermission().catch(() => {});
      }
    } catch (e) { /* 有些瀏覽器有這個函式但不用問：照樣開始 */ }
    if (denied) { $('why').textContent = '動作感測被拒絕了：請到「設定 › Safari › 動作與方向取用」打開後重新整理。（還是可以用拖曳和按鈕玩）'; }
    if (!window.isSecureContext && !/localhost|127\.0\.0\.1/.test(location.host)) { $('why').textContent = '手機必須用 https 網址開，才拿得到動作感測。'; }
    localStorage.setItem('room', code);
    $('start').classList.add('hidden'); $('pad').classList.remove('hidden'); $('room').textContent = '房間 ' + code;
    try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => {}); } catch (e) {}   // 不要等：有些瀏覽器會卡住
    net = Link.link(code, 'pad', onMsg, st => { if (st === 'replaced') setConn('被另一支手機取代了', 'bad'); else if (st !== 'open') setConn('重新連線中…', 'bad'); });
    window.addEventListener('devicemotion', onMotion);
    window.addEventListener('deviceorientation', e => { if (e.alpha == null) return; orient = {a:e.alpha, b:e.beta, g:e.gamma, ok:true}; if (yaw0 === null) calibrate(); });
  };

  function setConn(t, cls) { $('conn').textContent = t; $('conn').className = 'chip ' + (cls || ''); }
  function onMsg(m) {
    if (m.t === 'hello' || m.t === 'peer') { if (m.t === 'hello' ? m.peer : m.role === 'screen') screenOn = m.t === 'hello' ? m.peer : m.on; setConn(screenOn ? '已連上螢幕' : '等待電腦螢幕…', screenOn ? 'ok' : ''); }
    if (m.t === 'hit' && m.miss) { flash('揮空了', '走近岩壁，螢幕準星變亮再揮'); return; }
    if (m.t === 'hit') {
      const ore = ORE[m.ore];
      flash(ore ? `${ore} +${m.n || 1}` : (m.hard ? '太硬了！' : '碎石'), ore ? `背包 ${ore} ${m.total || ''}` : (m.near ? '碎石帶著光…附近有礦' : ''), !!ore);
      if (navigator.vibrate) navigator.vibrate(ore ? [30, 40, 60] : m.hard ? [80] : [25]);
    }
    if (m.t === 'mode') { mode = m.mode; }
  }

  // ---- 瞄準：手機方向（揮鎬的瞬間凍結，免得畫面亂甩）＋拖曳 ----
  function calibrate() { yaw0 = orient.a; pitch0 = orient.b; dragYaw = 0; dragPitch = 0; }
  // 歸零：手機現在的方向當正前方，螢幕視角拉回水平
  $('zero').onclick = () => { calibrate(); held = null; net && net.send({t:'recenter'}); if (navigator.vibrate) navigator.vibrate(20); flash('已歸零', '畫面回到正前方、水平'); };
  function setAim(on) { gyroAim = on; localStorage.setItem('gyroAim', on ? '1' : '0'); $('aimMode').textContent = '體感瞄準：' + (on ? '開' : '關'); $('aimMode').classList.toggle('on', on); if (on) { calibrate(); net && net.send({t:'recenter'}); } }
  $('aimMode').onclick = () => setAim(!gyroAim); setAim(gyroAim);
  function lookNow() {
    if (!orient.ok || yaw0 === null) return {y:dragYaw, p:dragPitch};
    let dy = orient.a - yaw0; dy = ((dy + 540) % 360) - 180;   // alpha 往左轉會變大；畫面也要往左轉
    return {y:dy * 0.9 + dragYaw, p:Math.max(-70, Math.min(70, (orient.b - pitch0) * 0.9 + dragPitch))};
  }
  let held = null;
  function sendLook(now) { if (!gyroAim || now - lastLook < 33 || now < freezeUntil) return; lastLook = now; const l = lookNow(); if (!held || l.y !== held.y || l.p !== held.p) { held = l; net && net.send({t:'look', y:+l.y.toFixed(1), p:+l.p.toFixed(1)}); } }

  // ---- 感測 → 手勢 ----
  let accMax = 0, gyroMax = 0;
  function onMotion(e) {
    const a = e.accelerationIncludingGravity || {}, r = e.rotationRate || {}, now = e.__t != null ? e.__t : performance.now();
    if (a.x == null) return;
    const s = {t:now, ax:a.x, ay:a.y, az:a.z, rx:r.beta || 0, ry:r.gamma || 0, rz:r.alpha || 0};
    if (rec) { rec.push([Math.round(now - rec.t0), +s.ax.toFixed(2), +s.ay.toFixed(2), +s.az.toFixed(2), Math.round(s.rx), Math.round(s.ry), Math.round(s.rz)]); if (now - rec.t0 > 5000) stopRec(); }
    const gyro = Math.hypot(s.rx, s.ry, s.rz); if (gyro > 140) freezeUntil = now + 260;
    const ev = det.push(s);
    // 數值面板
    const la = Math.abs(Math.hypot(s.ax, s.ay, s.az) - 9.81); accMax = Math.max(accMax * 0.96, la); gyroMax = Math.max(gyroMax * 0.96, gyro);
    $('mAcc').style.setProperty('--v', Math.min(100, accMax / 40 * 100) + '%'); $('vAcc').textContent = accMax.toFixed(0);
    $('mGyro').style.setProperty('--v', Math.min(100, gyroMax / 900 * 100) + '%'); $('vGyro').textContent = gyroMax.toFixed(0);
    if (ev) {
      net && net.send({t:'g', type:ev.type, dir:ev.dir, s:+ev.strength.toFixed(2)});
      flash(ev.type === 'jab' ? '鑿！' : ev.dir === 'side' ? '橫揮！' : '揮鎬！', `力道 ${Math.round(ev.strength * 100)}%`);
      $('last').textContent = `${ev.type}/${ev.dir}・加速度峰值 ${ev.peakAcc}・角速度峰值 ${ev.peakGyro}`;
    }
    sendLook(now);
  }
  let flashT = null;
  function flash(big, small, ore) { const f = $('flash'); $('flashBig').textContent = big; $('flashSmall').textContent = small || ''; f.classList.add('pop'); f.classList.toggle('ore', !!ore); clearTimeout(flashT); flashT = setTimeout(() => f.classList.remove('pop'), 220); }

  // ---- 圓形搖桿：上下＝前進後退、左右＝橫移；放開自動回中 ----
  (() => {
    const el = $('stick'), knob = $('knob'); let id = null, last = {x:0, y:0}, sentAt = 0;
    const send = (x, y, force) => { const now = performance.now(); if (!force && now - sentAt < 50) return; if (!force && Math.abs(x - last.x) < 0.04 && Math.abs(y - last.y) < 0.04) return; sentAt = now; last = {x, y}; net && net.send({t:'move', x:+x.toFixed(2), y:+y.toFixed(2)}); };
    const at = e => { const r = el.getBoundingClientRect(), R = r.width / 2; let dx = (e.clientX - r.left - R) / (R * 0.72), dy = (e.clientY - r.top - R) / (R * 0.72); const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
      knob.style.transform = `translate(${dx * R * 0.72}px, ${dy * R * 0.72}px)`; const dz = l < 0.15 ? 0 : 1; send(dx * dz, -dy * dz); };
    el.addEventListener('pointerdown', e => { id = e.pointerId; el.setPointerCapture(id); at(e); });
    el.addEventListener('pointermove', e => { if (e.pointerId === id) at(e); });
    const up = e => { if (e.pointerId !== id) return; id = null; knob.style.transform = ''; send(0, 0, true); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  })();
  // ---- 轉頭區：拖曳轉視角（送增量，螢幕端直接轉）----
  (() => {
    const el = $('look'); let id = null, px = 0, py = 0, acc = {dx:0, dy:0}, t = null;
    const flush = () => { t = null; if (Math.abs(acc.dx) + Math.abs(acc.dy) < 0.05) return; net && net.send({t:'turn', dx:+acc.dx.toFixed(2), dy:+acc.dy.toFixed(2)}); acc = {dx:0, dy:0}; };
    el.addEventListener('pointerdown', e => { id = e.pointerId; el.setPointerCapture(id); px = e.clientX; py = e.clientY; el.classList.add('on'); });
    el.addEventListener('pointermove', e => { if (e.pointerId !== id) return; acc.dx += (e.clientX - px) * 0.35; acc.dy += (e.clientY - py) * 0.3; px = e.clientX; py = e.clientY; if (!t) t = setTimeout(flush, 33); });
    const up = e => { if (e.pointerId !== id) return; id = null; el.classList.remove('on'); flush(); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  })();
  $('mode') && ($('mode').onclick = () => {});

  // ---- 錄一段原始感測傳給電腦（調手勢門檻用）----
  $('rec').onclick = () => { rec = []; rec.t0 = performance.now(); $('rec').textContent = '錄製中…請揮幾下'; };
  function stopRec() { const data = rec; rec = null; $('rec').textContent = '錄 5 秒動作傳到電腦'; for (let i = 0; i < data.length; i += 80) net && net.send({t:'rec', part:i / 80, last:i + 80 >= data.length, d:data.slice(i, i + 80)}); flash('已傳到電腦', `${data.length} 筆感測`); }

  // 測試用：讓自動測試直接灌感測資料
  window.__phone = {feed: arr => { const b = performance.now() - (arr[0] ? arr[0].t : 0) + 400; arr.forEach(s => onMotion({__t:b + s.t, accelerationIncludingGravity:{x:s.ax, y:s.ay, z:s.az}, rotationRate:{beta:s.rx, gamma:s.ry, alpha:s.rz}})); }, get net() { return net; }};
})();
