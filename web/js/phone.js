// 手機搖桿：讀動作感測 → 辨識手勢 → 用 WebSocket 傳給電腦螢幕。
// 送出：q（瞄準方向）、move（搖桿）、g（手勢或點按）、act（帶路、連挖、站點）、rec（感測記錄）
// 收到：hit（震動＋提示）、trail（目標）、prox（距離）、me（站點）、peer（配對）
(() => {
  const $ = id => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  // 禁用儲存空間的瀏覽器也能配對。
  function read(key) { try { return localStorage.getItem(key) || ''; } catch { return ''; } }
  function save(key, value) { try { localStorage.setItem(key, value); } catch {} }
  $('code').value = (qs.get('room') || read('room')).trim().toUpperCase();
  $('pname').value = read('pname');
  $('dbg').classList.toggle('hidden', qs.get('debug') !== '1');
  let net = null, paired = false, det = new Gesture.GestureDetector(), playerName = '';
  let fastAt = -1e9, lastLook = 0, freezeUntil = 0, rec = null;
  let wakeLock = null, wakeRequest = 0, sensorTimer, manual = false, warned = false;
  const ORE = {1:'銅頁石', 2:'翠晶', 3:'熔晶', 4:'虹晶'};

  const startHint = $('why').innerHTML;
  function message(t) { $('why').textContent = t; $('why').classList.add('error'); }
  $('pairForm').onsubmit = e => { e.preventDefault(); join(true); };
  $('manual').onclick = () => join(false);
  $('leave').onclick = () => leave();

  function join(motion) {
    if (net) return;
    const code = $('code').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,8}$/.test(code)) { message('請輸入電腦畫面上的英數房間碼'); $('code').focus(); return; }
    playerName = $('pname').value.trim().slice(0, 12);
    save('room', code); save('pname', playerName);
    Feel.unlock();
    manual = !motion;
    $('start').classList.add('hidden');
    $('pad').classList.remove('hidden');
    $('room').textContent = '房間 ' + code;
    setConn('連線中…');
    net = Link.link(code, 'pad', onMsg, onState);
    senseStatus();
    if (motion) {
      // iOS 要在同一次點擊裡同時請求兩種權限，不等待對話框就能操作搖桿。
      const session = net;
      const warn = () => { if (net === session) { warned = true; senseStatus(); } };
      sensorTimer = setTimeout(warn, 2500);
      for (const api of [window.DeviceMotionEvent, window.DeviceOrientationEvent]) {
        if (!api?.requestPermission) continue;
        try { api.requestPermission().then(r => { if (r === 'denied') warn(); }, warn); }
        catch { warn(); }
      }
      window.addEventListener('devicemotion', onMotion);
      window.addEventListener('deviceorientation', onOrientation);
    }
    stayAwake();
  }

  function senseStatus() {
    const touch = manual || (warned && !gotOrient);
    $('pad').classList.toggle('touch', touch);
    $('zero').textContent = touch ? '視角歸零' : '歸零';
    $('motionWarn').classList.toggle('hidden', manual || !warned || (motionSeen && gotOrient));
    $('motionWarn').textContent = !window.isSecureContext ? '動作感測需要 HTTPS，現在可用觸控。'
      : !gotOrient ? '未收到方向感測，可用搖桿和揮鎬按鈕。' : '未收到揮動感測，請按「揮鎬」。';
    if (touch) flash('觸控模式', '點「找礦」帶路，按住揮鎬就能連挖');
    else if (!gotOrient) flash('握緊手機', '螢幕朝向自己，手機直立後按歸零');
  }

  async function stayAwake() {
    if (!net || document.hidden || !navigator.wakeLock || wakeLock) return;
    const request = ++wakeRequest;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (request !== wakeRequest) { await lock.release(); return; }
      wakeLock = lock;
      lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
    } catch {} // 省電模式可拒絕，不影響遊戲
  }
  function rest() {
    releaseControls();
    dustEnd(false);
    stopRec(false);
    wakeRequest++;
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }
  function clearScreen() {
    paired = false;
    releaseControls();
    dustEnd(false);
    stopRec(false);
    setProximity(-1);
    setTrail({});
    clearTimeout(powerTimer);
    $('power').classList.remove('on');
    flash('等待螢幕', '重新連線後就能繼續');
    ST = null;
    $('pGold').textContent = '0'; $('pFrag').textContent = ''; $('pPick').textContent = '鐵鎬';
    $('panel').className = 'panel hidden';
    $('panel').replaceChildren();
    $('panel')._h = '';
    $('pad').classList.remove('trading', 'forging', 'timing', 'sheetOpen');
    stickLabels();
  }
  function leave(reason) {
    clearTimeout(sensorTimer);
    window.removeEventListener('devicemotion', onMotion);
    window.removeEventListener('deviceorientation', onOrientation);
    rest();
    const old = net;
    net = null;
    old?.close();
    clearScreen();
    motionSeen = gotOrient = warned = false;
    qNow = q0 = lastQ = null;
    freezeUntil = lastLook = 0;
    fastAt = -1e9;
    det = new Gesture.GestureDetector();
    $('pad').classList.add('hidden'); $('start').classList.remove('hidden');
    if (reason) message(reason);
    else { $('why').classList.remove('error'); $('why').innerHTML = startHint; }
  }
  function onState(state) {
    if (!net) return;
    if (state === 'replaced') leave('另一支手機已連上這個房間。請確認電腦上的房間碼。');
    else if (state === 'closed') { clearScreen(); setConn('重新連線中…', 'bad'); }
  }
  window.addEventListener('blur', releaseControls);
  window.addEventListener('pagehide', rest);
  document.addEventListener('visibilitychange', () => document.hidden ? rest() : stayAwake());

  function setConn(t, cls) { $('conn').textContent = t; $('conn').className = 'chip ' + (cls || ''); }
  function onMsg(m) {
    if (m.t === 'hello' || (m.t === 'peer' && m.role === 'screen')) {
      paired = !!(m.t === 'hello' ? m.peer : m.on);
      if (!paired) clearScreen();
      else {
        if (playerName) net.send({t:'name', name:playerName});
        if (gotOrient) flash('握緊手機', '手機直立後按歸零，或用手指按住揮鎬');
        else senseStatus();
      }
      setConn(paired ? '已連上螢幕' : '等待電腦螢幕…', paired ? 'ok' : '');
    }
    if (m.t === 'trail') setTrail(m);
    if (m.t === 'hit' && m.miss) { flash('揮空了', '走近岩壁，螢幕準星變亮再揮'); Feel.play('miss'); return; }
    if (m.t === 'hit') {
      const ore = Number.isInteger(m.ore) && ORE[m.ore];
      const strength = Number.isFinite(m.s) ? Math.max(0, Math.min(1, m.s)) : 0.7;
      const count = Number.isSafeInteger(m.n) ? m.n : 1;
      // 命中時才震動。裂痕越深，第二下脈衝越長，破礦則改成三拍。
      lastTick = performance.now();
      Feel.play('swing', strength);
      if (ore) {
        // hit 到達時伺服器還沒結算背包，等下一筆 me 再補上正確的總數。
        flash(`${ore} +${count}`, '沿著閃光繼續挖', true);
        oreHint = m.ore;
        meter(1, true);
        Feel.play('ore', m.ore); Feel.buzz([30, 40, 60, 40, 90]);
      } else if (Number.isFinite(m.prog)) {
        const progress = Math.max(0, Math.min(1, m.prog));
        flash(`裂開 ${Math.round(progress * 100)}%`, progress >= 1 ? '礦脈露出來了' : '對準裂痕，繼續挖');
        meter(progress, true);
        Feel.play('crack', progress); Feel.buzz([15, 25, 15 + Math.round(35 * progress)]);
      } else if (m.hard) {
        flash('岩壁太硬', '換個位置再試'); Feel.play('hard'); Feel.buzz(80);
      } else {
        flash('碎石', m.near ? '碎石帶著光，附近有礦' : '找找岩壁上的金色閃光');
        Feel.play('rubble'); Feel.buzz(Math.round(20 + 60 * strength));
      }
    }
    if (m.t === 'prox' && Number.isFinite(m.d)) setProximity(m.d);
    if (m.t === 'tap') { Feel.play('hard'); Feel.buzz(25); }
    if (m.t === 'me') renderPanel(m);
    if (m.t === 'dust' && !document.hidden && Number.isInteger(m.ore) && ORE[m.ore]) dustStart(m);
  }

  // ---- 手機姿態：瞄準和礦鎬都跟著手機轉（四元數，相對於「歸零」那一刻的方向）----
  // deviceorientation 的 alpha/beta/gamma（Z-X'-Y'' 順序）→ 四元數。手機座標：x 右、y 往螢幕頂端、z 從螢幕朝外。
  const D2R = Math.PI / 180;
  function quatOf(a, b, g) {
    const x = b * D2R / 2, y = g * D2R / 2, z = a * D2R / 2, cX = Math.cos(x), cY = Math.cos(y), cZ = Math.cos(z), sX = Math.sin(x), sY = Math.sin(y), sZ = Math.sin(z);
    return [sX * cY * cZ - cX * sY * sZ, cX * sY * cZ + sX * cY * sZ, cX * cY * sZ + sX * sY * cZ, cX * cY * cZ - sX * sY * sZ];
  }
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const qinv = q => [-q[0], -q[1], -q[2], q[3]];
  let q0 = null, qNow = null, lastQ = null;
  // 歸零：不管按下去時手機怎麼拿，都以「手機直立、螢幕對著自己、背面朝向現在面對的方向」當基準，
  // 這樣直立拿著＝畫面水平，不會因為按開始時手機平放就一直看著天花板或地板。
  const rot = (q, v) => { const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
    return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]; };
  function uprightAt(q) {
    let f = rot(q, [0, 0, -1]); f = [f[0], f[1], 0];                       // 背面朝向（地面座標：x 東、y 北、z 上），取水平分量
    if (Math.hypot(f[0], f[1]) < 0.5) { const t = rot(q, [0, 1, 0]); f = [t[0], t[1], 0]; }   // 手機平放：用頂端方向
    const L = Math.hypot(f[0], f[1]) || 1; f = [f[0] / L, f[1] / L, 0];
    const Y = [0, 0, 1], Z = [-f[0], -f[1], 0], X = [Y[1] * Z[2] - Y[2] * Z[1], Y[2] * Z[0] - Y[0] * Z[2], Y[0] * Z[1] - Y[1] * Z[0]];
    const m00 = X[0], m01 = Y[0], m02 = Z[0], m10 = X[1], m11 = Y[1], m12 = Z[1], m20 = X[2], m21 = Y[2], m22 = Z[2], tr = m00 + m11 + m22;
    let qx, qy, qz, qw;
    if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; qw = 0.25 * S; qx = (m21 - m12) / S; qy = (m02 - m20) / S; qz = (m10 - m01) / S; }
    else if (m00 > m11 && m00 > m22) { const S = Math.sqrt(1 + m00 - m11 - m22) * 2; qw = (m21 - m12) / S; qx = 0.25 * S; qy = (m01 + m10) / S; qz = (m02 + m20) / S; }
    else if (m11 > m22) { const S = Math.sqrt(1 + m11 - m00 - m22) * 2; qw = (m02 - m20) / S; qx = (m01 + m10) / S; qy = 0.25 * S; qz = (m12 + m21) / S; }
    else { const S = Math.sqrt(1 + m22 - m00 - m11) * 2; qw = (m10 - m01) / S; qx = (m02 + m20) / S; qy = (m12 + m21) / S; qz = 0.25 * S; }
    return [qx, qy, qz, qw];
  }
  function calibrate() { if (qNow) q0 = uprightAt(qNow); }
  // 歸零：手機現在的方向當正前方，螢幕視角拉回水平
  $('zero').onclick = () => { calibrate(); lastQ = null; net && net.send({t:'recenter'}); Feel.buzz(20); flash('已歸零', gotOrient ? '手機現在指的方向＝正前方' : '視角已恢復水平'); };
  function sendLook(now) {
    if (!qNow || !q0 || now - lastLook < (now - fastAt < 300 ? 14 : 33)) return;   // 揮的時候送快一點（約 70 次／秒），鎬尖碰撞才準
    let r = qmul(qinv(q0), qNow); if (r[3] < 0) r = r.map(v => -v);
    const frozen = now < freezeUntil ? 1 : 0;
    if (lastQ && !frozen && now - lastLook < 500 && Math.abs(r[0] - lastQ[0]) + Math.abs(r[1] - lastQ[1]) + Math.abs(r[2] - lastQ[2]) < 0.002) return;   // 沒動也每 0.5 秒送一次，螢幕才知道手機還在
    lastLook = now; lastQ = r; net && net.send({t:'q', q:r.map(v => +v.toFixed(4)), f:frozen, ts:Math.round(now)});
  }

  // ---- 感測 → 手勢 ----
  let accMax = 0, gyroMax = 0, motionSeen = false;
  function onOrientation(e) {
    if (!net || document.hidden || ![e.alpha, e.beta, e.gamma].every(Number.isFinite)) return;
    if (!gotOrient) {
      gotOrient = true;
      senseStatus();
      flash('握緊手機', '螢幕朝向自己，手機直立後按歸零');
      if (ST) renderPanel(ST);
    }
    qNow = quatOf(e.alpha, e.beta, e.gamma);
    if (!q0) calibrate();
    sendLook(performance.now());
  }
  function onMotion(e) {
    if (!net || document.hidden) return;
    const a = e.accelerationIncludingGravity || {}, r = e.rotationRate || {}, now = e.__t != null ? e.__t : performance.now();
    if (![a.x, a.y, a.z].every(Number.isFinite)) return;
    if (!motionSeen) { motionSeen = true; senseStatus(); }
    const lin = e.acceleration && [e.acceleration.x, e.acceleration.y, e.acceleration.z].every(Number.isFinite) ? e.acceleration : null, s = {t:now, ax:a.x, ay:a.y, az:a.z, rx:r.beta || 0, ry:r.gamma || 0, rz:r.alpha || 0};
    if (lin) { s.lx = lin.x; s.ly = lin.y; s.lz = lin.z; }   // 手機直接給不含重力的加速度：比自己濾準
    if (rec) { rec.push([Math.round(now - rec.t0), +s.ax.toFixed(2), +s.ay.toFixed(2), +s.az.toFixed(2), Math.round(s.rx), Math.round(s.ry), Math.round(s.rz)]); if (now - rec.t0 > 5000) stopRec(); }
    const gyro = Math.hypot(s.rx, s.ry, s.rz); if (gyro > 250) freezeUntil = now + 200; if (gyro > 150) fastAt = now;   // 只有揮鎬這種快動作才鎖視角；轉手機看四周通常 < 200°/s
    if (qNow) s.up = rot(qNow, [0, 1, 0])[2];   // 手機頂端朝上的程度（1＝直立朝上、0＝水平、-1＝朝下）：分辨「劈下去」和「舉起來」
    const ev = det.push(s);
    // 數值面板
    if ($('dbg').open) {
      const la = Math.abs(Math.hypot(s.ax, s.ay, s.az) - 9.81); accMax = Math.max(accMax * 0.96, la); gyroMax = Math.max(gyroMax * 0.96, gyro);
      $('mAcc').style.setProperty('--v', Math.min(100, accMax / 40 * 100) + '%'); $('vAcc').textContent = accMax.toFixed(0);
      $('mGyro').style.setProperty('--v', Math.min(100, gyroMax / 900 * 100) + '%'); $('vGyro').textContent = gyroMax.toFixed(0);
    }
    if (digPointer !== null) { sendLook(now); return; }
    if (ev && ev.type === 'weak') { flash('輕輕揮動', '握緊手機，用手腕向下揮，注意周圍距離'); net && net.send({t:'weak'}); }
    else if (ev) {
      net && net.send({t:'g', type:ev.type, dir:ev.dir, s:+ev.strength.toFixed(2)});
      Feel.play('whoosh', ev.strength);   // VR：揮的時候只有破風聲；鎬尖真的碰到岩面，電腦回 hit 才響、才震
      flash(ev.strength > 0.85 ? '重擊！' : ev.strength > 0.45 ? '揮鎬！' : '輕敲', `力道 ${Math.round(ev.strength * 100)}%` + (ev.strength < 0.45 ? '・保持小幅度' : ''));
      meter(ev.strength);
      $('last').textContent = `${ev.type}/${ev.dir}・加速度峰值 ${ev.peakAcc}・角速度峰值 ${ev.peakGyro}`;
    }
    sendLook(now);
  }
  let powerTimer;
  function meter(value, cracking = false) {
    const power = $('power');
    power.style.setProperty('--v', Math.round(value * 100) + '%');
    power.classList.toggle('cracking', cracking);
    power.classList.add('on');
    clearTimeout(powerTimer);
    powerTimer = setTimeout(() => power.classList.remove('on'), cracking ? 2300 : 850);
  }

  let guideAction = '找礦', showOreDistance = true;
  function atDestination() {
    return (ST?.station === 'sell' && guideAction === '去賣礦') ||
      (ST?.station === 'forge' && guideAction === '去鍛造');
  }
  function sheetGuide() {
    const button = $('sheetGuide');
    if (!button) return;
    button.classList.toggle('hidden', !ST?.station || !!ST.forge || atDestination());
    button.textContent = guideAction;
  }
  function setTrail(m) {
    const label = ['找礦','去賣礦','去鍛造','停止帶路'].includes(m.action) ? m.action : '找礦';
    const guiding = label === '停止帶路', wasGuiding = guideAction === '停止帶路';
    // 升級材料齊了，停止續按，避免下一個心跳又開始揮鎬。
    if (label !== guideAction && !guiding && label !== '找礦') endDig();
    guideAction = label;
    if (!guiding) showOreDistance = label === '找礦';
    $('guideLabel').textContent = label;
    $('guideOre').classList.toggle('guiding', guiding);
    $('trailText').textContent = typeof m.text === 'string' && m.text ? m.text.slice(0, 50) : '跟著金色閃光找礦';
    $('pad').classList.toggle('near', !!m.near && showOreDistance);
    sheetGuide();
    setProximity(prox);
    if (guiding && !wasGuiding) {
      $('power').classList.remove('on');
      flash('帶路中', '推搖桿就能自己走');
    } else if (wasGuiding && !guiding) {
      if (m.near && showOreDistance) flash('靠近礦脈了', '瞄準閃光，按住「揮鎬」連挖');
      else flash('已停止帶路', `按「${label}」繼續`);
    }
  }
  let flashT = null, oreHint = 0;
  function flash(big, small, ore) {
    oreHint = 0;
    const f = $('flash');
    $('flashBig').textContent = big;
    $('flashSmall').textContent = small || '';
    f.classList.add('pop');
    f.classList.toggle('ore', !!ore);
    clearTimeout(flashT);
    flashT = setTimeout(() => f.classList.remove('pop'), 220);
  }

  // ---- 圓形搖桿：上下＝前進後退、左右＝轉向；放開自動回中 ----
  const stick = $('stick'), knob = $('knob');
  let pointer = null, sentAt = 0, lastX = 0, lastY = 0, moveTimer;
  function sendMove(x, y, force = false) {
    const now = performance.now();
    if (!force) {
      if (Math.abs(x - lastX) < 0.03 && Math.abs(y - lastY) < 0.03 && (x || y)) return;
      if (x === lastX && y === lastY) return;
      if (now - sentAt < 33) {
        clearTimeout(moveTimer);
        moveTimer = setTimeout(() => sendMove(x, y), 33 - (now - sentAt));
        return;
      }
    }
    clearTimeout(moveTimer);
    sentAt = now; lastX = x; lastY = y;
    const held = !!(x || y);
    net?.send({t:'move', x:+x.toFixed(2), y:+y.toFixed(2), held});
    if (held) moveTimer = setTimeout(() => sendMove(x, y, true), 350);
  }
  function moveStick(e) {
    if (pointer !== e.pointerId) return;
    const rect = stick.getBoundingClientRect(), R = rect.width / 2;
    if (R <= 0) return;
    let dx = (e.clientX - rect.left - R) / (R * 0.72), dy = (e.clientY - rect.top - R) / (R * 0.72);
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    knob.style.transform = `translate(${dx * R * 0.72}px, ${dy * R * 0.72}px)`;
    // 中間 12% 是死區，再用平滑曲線控制速度。
    const m = Math.min(1, l), k = m < 0.12 ? 0 : Math.pow((m - 0.12) / 0.88, 1.4) / (m || 1);
    sendMove(dx * k, -dy * k);
  }
  function releaseStick(e) {
    if (pointer === null || (e && e.pointerId !== pointer)) return;
    pointer = null;
    knob.style.transform = '';
    sendMove(0, 0, true);
  }
  stick.addEventListener('pointerdown', e => {
    if (pointer !== null || e.button !== 0) return;
    pointer = e.pointerId;
    stick.setPointerCapture(pointer);
    sentAt = -Infinity;
    moveStick(e);
  });
  stick.addEventListener('pointermove', moveStick);
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.addEventListener(event, releaseStick);
  function hasScreen() {
    if (!paired) flash('等待螢幕', '請確認電腦上的房間碼，或點右上角換房');
    return paired;
  }
  function guideOre() {
    if (!hasScreen()) return;
    if (atDestination() && panel.classList.contains('min')) return panel.querySelector('[data-sheet]').click();
    releaseControls();
    act({a:'guideOre'});
  }
  $('guideOre').onclick = guideOre;

  // 短按只發一次揮鎬。按住連挖由螢幕跟著鎬的回彈節奏觸發，手機只送續按訊號。
  const dig = $('tapDig');
  let digPointer = null, digging = false, digTimer;
  function tapDig() {
    if (!hasScreen() || !net?.send({t:'g', type:'swing', dir:'down', s:0.8, tap:true})) return;
    Feel.play('whoosh', 0.8);
  }
  function endDig(e) {
    if (digPointer === null || (e && e.pointerId !== digPointer)) return;
    clearTimeout(digTimer);
    digPointer = null;
    dig.classList.remove('pressed');
    $('digHint').textContent = '按住連挖';
    if (digging) net?.send({t:'act', a:'mineOff'});
    else if (e?.type === 'pointerup') tapDig();
    digging = false;
  }
  function holdDig() {
    if (!paired || document.hidden || dust || ST?.forge || digPointer === null) return endDig();
    if (!net?.send({t:'act',a:'mineOn'})) return endDig();
    if (!digging) {
      digging = true;
      $('digHint').textContent = '放開停止';
      Feel.play('whoosh', 0.8);
    }
    digTimer = setTimeout(holdDig, 350);
  }
  dig.addEventListener('pointerdown', e => {
    if (digPointer !== null || e.button !== 0 || !hasScreen() || dust || ST?.forge) return;
    e.preventDefault();
    Feel.unlock();
    digPointer = e.pointerId;
    dig.setPointerCapture(e.pointerId);
    dig.classList.add('pressed');
    digTimer = setTimeout(holdDig, 160);
  });
  dig.addEventListener('pointermove', e => {
    if (e.pointerId !== digPointer) return;
    const r = dig.getBoundingClientRect(), margin = 12;
    if (e.clientX < r.left - margin || e.clientX > r.right + margin ||
        e.clientY < r.top - margin || e.clientY > r.bottom + margin) endDig(e);
  });
  for (const event of ['pointerup','pointercancel','lostpointercapture']) dig.addEventListener(event, endDig);
  dig.onclick = e => {
    // 鍵盤和輔助工具的 click 不經過指標事件。
    if (!e.detail && !e.pointerType && !ST?.forge && !dust) { Feel.unlock(); tapDig(); }
  };

  // ---- 錢包和站點面板：收購站賣礦、鍛造坊選材／淬火／放棄、新礦區 ----
  let ST = null, gotOrient = false;   // gotOrient：這支手機有沒有陀螺儀姿態
  const act = m => { net && net.send(Object.assign({t:'act'}, m)); Feel.buzz(10); };
  const panel = $('panel'), releaseHold = Panel.bind(panel, act);
  function sendBeat() {
    if (!hasScreen() || ST?.forge) return;
    releaseControls();
    act({a:'listen'});
  }
  // Send on contact. A normal click waits for release and adds the entire
  // duration of the tap to the relay delay.
  $('padListen').onpointerdown = e => {
    if (e.button || !e.isPrimary) return;
    e.preventDefault();
    sendBeat();
  };
  $('padListen').onclick = e => {
    if (!e.detail && !e.pointerType) sendBeat();
  };
  function stickLabels(step) {
    const labels = step === 'edge' ? ['加壓', '放鬆', '往左', '往右'] :
      step === 'cut' ? ['', '', '往左', '往右'] : ['前進', '後退', '左轉', '右轉'];
    stick.querySelectorAll('span').forEach((span, i) => { span.textContent = labels[i]; });
    stick.setAttribute('aria-label', labels.filter(Boolean).join('、'));
  }
  function renderPanel(m) {
    const me = m.me;
    if (typeof me?.pick?.name !== 'string' || !Number.isFinite(me.stats?.power) || !Number.isSafeInteger(me.gold) || !Number.isSafeInteger(me.frag)) return;
    $('pGold').textContent = me.gold; $('pFrag').textContent = me.frag ? `碎片 ${me.frag}` : '';
    $('pPick').textContent = `${me.pick.name}・力量 ${me.stats.power.toFixed(2)}`;
    if (oreHint && Number.isSafeInteger(me.ore?.[oreHint])) {
      $('flashSmall').textContent = `背包已有 ${me.ore[oreHint]} 顆${ORE[oreHint]}`;
    }
    const h = Panel.html(m, gotOrient ? 'gyro' : 'stick');
    const changed = m.station !== ST?.station || m.forge !== ST?.forge;
    ST = m;
    if (changed) {
      releaseControls();
      stickLabels(m.forge);
      panel.classList.remove('min');
    }
    if (changed || panel._h !== h) {
      releaseHold();
      const scroll = changed ? 0 : panel.querySelector('.sheetBody')?.scrollTop || 0;
      const title = (/<h3>(.*?)<\/h3>/.exec(h) || [])[1] || '新礦區';
      panel._h = h;
      Panel.replace(panel, h ? `<div class="sheetHead"><b>${title}</b><button id="sheetGuide" class="go"></button><button data-sheet="1">${panel.classList.contains('min') ? '▲ 打開' : '▼ 收起'}</button></div><div class="sheetBody">${h}</div>` : '');
      sheetGuide();
      if (h) panel.querySelector('.sheetBody').scrollTop = scroll;
    }
    panel.classList.toggle('hidden', !h);
    $('pad').classList.toggle('trading', !!h);
    $('pad').classList.toggle('forging', !!h && !!m.forge);
    $('pad').classList.toggle('timing', !!h && (m.forge === 'hammer' || m.forge === 'quench'));
    $('pad').classList.toggle('sheetOpen', !!h && !panel.classList.contains('min'));
  }
  panel.addEventListener('click', e => {
    if (e.target.id === 'sheetGuide') return guideOre();
    const b = e.target.closest('button[data-sheet]');
    if (!b) return;
    releaseControls();
    const min = panel.classList.toggle('min');
    $('pad').classList.toggle('sheetOpen', !min);
    b.textContent = min ? '▲ 打開' : '▼ 收起';
  });

  // 按住 1 秒回村。離開按鈕、切換分頁或連線中斷時，取消所有持續動作。
  const home = $('home');
  let homeTimer, homePointer = null;
  function cancelHome(e) {
    if (homePointer === null || (e && e.pointerId !== homePointer)) return;
    clearTimeout(homeTimer);
    homePointer = null;
    home.classList.remove('hold');
  }
  home.addEventListener('pointerdown', e => {
    if (homePointer !== null || e.button !== 0 || !hasScreen()) return;
    e.preventDefault();
    endDig();
    homePointer = e.pointerId;
    home.classList.add('hold');
    homeTimer = setTimeout(() => {
      cancelHome();
      if (!net?.send({t:'home'})) return;
      flash('回到村子', '右邊收購站賣礦・左邊鍛造坊打鎬'); Feel.buzz(40);
    }, 1000);
  });
  // 觸控螢幕會自動捕捉指標，滑出按鈕時不一定派發 pointerleave。
  home.addEventListener('pointermove', e => {
    if (e.pointerId !== homePointer) return;
    const r = home.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cancelHome(e);
  });
  for (const event of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) home.addEventListener(event, cancelHome);
  function releaseControls() { releaseStick(); endDig(); cancelHome(); releaseHold(); }

  // ---- 靠近礦：像蓋格計數器，越近滴得越快（Android 會跟著輕震）----
  let prox = -1, lastTick = 0, proxTimer = null;
  function setProximity(distance) {
    prox = distance;
    $('trailDistance').textContent = distance >= 0 && showOreDistance ? `${distance.toFixed(1)} m` : '';
    if (!showOreDistance || !(prox > 0 && prox < 3.5)) {
      clearInterval(proxTimer); proxTimer = null;
    } else if (proxTimer === null) {
      proxTimer = setInterval(() => {
        const now = performance.now();
        if (document.hidden || dust || digging || ST?.station || now - lastTick <= 140 + prox * 260) return;
        lastTick = now; Feel.play('tick', 1 - prox / 3.5); Feel.buzz(8);
      }, 40);
    }
  }

  // ---- 吹灰：挖到比較稀有的礦時，礦上蓋著一層岩灰。5 秒內對手機吹氣（或手指來回擦）吹乾淨，多拿一顆 ----
  let dust = null, dustTimer;
  function dustStart(m) {
    releaseControls();
    Feel.micStop();
    $('micOn').disabled = false;
    $('micOn').textContent = '開啟麥克風吹氣';
    dust = {id:m.id, p:0, t0:performance.now(), last:performance.now(), sent:0, rubX:null, whoosh:0};
    $('dustOre').textContent = (ORE[m.ore] || '礦') + ' 上面蓋著岩灰，吹乾淨多拿一顆';
    $('dustBar').style.width = '0%';
    $('pad').classList.add('dusting');
    $('dust').classList.remove('hidden');
    clearInterval(dustTimer);
    dustTimer = setInterval(updateDust, 33);
  }
  function dustEnd(ok) {
    if (!dust) return;
    clearInterval(dustTimer);
    const id = dust.id;
    dust = null;
    Feel.micStop();
    net?.send({t:'blow', id, ok});
    if (ok) { Feel.play('clean'); Feel.buzz([20, 30, 20, 30, 120]); flash('吹乾淨了！', '多拿一顆', true); }
    $('pad').classList.remove('dusting');
    $('dust').classList.add('hidden');
  }
  $('micOn').onclick = async () => {
    if (!dust) return;
    const current = dust, button = $('micOn');
    button.disabled = true;
    button.textContent = '開啟中…';
    const ok = await Feel.micStart();
    if (dust !== current) return;
    button.textContent = ok ? '麥克風已開' : '無法收音，請用手指擦';
  };
  $('rub').addEventListener('pointermove', e => { if (!dust) return; if (dust.rubX != null) dust.p += Math.min(40, Math.abs(e.clientX - dust.rubX)) / 1400; dust.rubX = e.clientX; });
  for (const event of ['pointerup', 'pointercancel', 'pointerleave']) $('rub').addEventListener(event, () => { if (dust) dust.rubX = null; });
  function updateDust() {
    if (!dust) return;
    const now = performance.now(), dt = (now - dust.last) / 1000; dust.last = now;
    const r = Feel.micRead(); if (r && r.blowing) { dust.p += dt / 1.1; if (now - dust.whoosh > 160) { dust.whoosh = now; Feel.play('whoosh', dust.p); } }
    dust.p = Math.min(1, dust.p); $('dustBar').style.width = Math.round(dust.p * 100) + '%';
    if (now - dust.sent > 100) { dust.sent = now; net && net.send({t:'blowp', id:dust.id, p:+dust.p.toFixed(2)}); }
    if (dust && (dust.p >= 1 || now - dust.t0 > 5000)) dustEnd(dust.p >= 1);
  }

  // ---- 錄一段原始感測傳給電腦（調手勢門檻用）----
  let recTimer;
  $('rec').onclick = () => {
    if (rec || !hasScreen()) return;
    rec = []; rec.t0 = performance.now();
    $('rec').textContent = '錄製中…請揮幾下';
    recTimer = setTimeout(stopRec, 5000);
  };
  function stopRec(send = true) {
    if (!rec) return;
    clearTimeout(recTimer);
    const data = rec; rec = null;
    $('rec').textContent = '錄 5 秒動作傳到電腦';
    if (!send) return;
    if (!data.length) { flash('沒有感測資料', '請檢查動作感測權限'); return; }
    for (let i = 0; i < data.length; i += 40) {
      if (!net?.send({t:'rec', part:i / 40, last:i + 40 >= data.length, d:data.slice(i, i + 40)})) return;
    }
    flash('已傳到電腦', `${data.length} 筆感測`);
  }

  // 測試用：讓自動測試直接灌感測資料
  window.__phone = {markGyro:() => { gotOrient = true; }, get q0() { return q0; }, rel:() => qNow && q0 ? qmul(qinv(q0), qNow) : null, orient:(a, b, g) => { lastLook = 0; onOrientation({alpha:a, beta:b, gamma:g}); }, freeze:ms => { freezeUntil = performance.now() + ms; }, feed: arr => { const b = performance.now() - (arr[0] ? arr[0].t : 0) + 400; arr.forEach(s => onMotion({__t:b + s.t, accelerationIncludingGravity:{x:s.ax, y:s.ay, z:s.az}, rotationRate:{beta:s.rx, gamma:s.ry, alpha:s.rz}})); }, get net() { return net; }, get dust() { return dust; }, get prox() { return prox; }, get panel() { return ST; }};
})();
