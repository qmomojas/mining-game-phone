// 手機搖桿：讀動作感測 → 辨識手勢 → 用 WebSocket 傳給電腦螢幕。
// 送出：look（瞄準方向）、move（按住前進/後退）、g（手勢）、rec（錄到的原始感測，調手感用）
// 收到：hit（挖到東西 → 震動＋提示）、peer（螢幕在不在）
(() => {
  const $ = id => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  $('code').value = (qs.get('room') || localStorage.getItem('room') || '').toUpperCase();
  $('pname').value = localStorage.getItem('pname') || '';
  let net = null, det = new Gesture.GestureDetector(), mode = 'mine';
  let fastAt = -1e9, screenOn = false, yaw0 = null, pitch0 = 0, lastLook = 0, freezeUntil = 0, dragYaw = 0, dragPitch = 0;
  let orient = {a:0, b:0, g:0, ok:false}, rec = null;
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
    Feel.unlock();   // 手機喇叭：要在這次點擊裡解鎖
    localStorage.setItem('room', code);
    const nm = $('pname').value.trim().slice(0, 12); localStorage.setItem('pname', nm);
    $('start').classList.add('hidden'); $('pad').classList.remove('hidden'); $('room').textContent = '房間 ' + code;
    try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => {}); } catch (e) {}   // 不要等：有些瀏覽器會卡住
    net = Link.link(code, 'pad', onMsg, st => { if (st === 'replaced') setConn('被另一支手機取代了', 'bad'); else if (st !== 'open') setConn('重新連線中…', 'bad'); });
    window.addEventListener('devicemotion', onMotion);
    setTimeout(() => { if (!motionSeen) $('motionWarn').classList.remove('hidden'); }, 2500);   // 2.5 秒內完全沒收到感測：多半是權限沒開
    window.addEventListener('deviceorientation', e => { if (e.alpha == null) return; orient = {a:e.alpha, b:e.beta, g:e.gamma, ok:true}; qNow = quatOf(e.alpha, e.beta, e.gamma); if (!q0) calibrate(); sendLook(performance.now()); });
  };

  function setConn(t, cls) { $('conn').textContent = t; $('conn').className = 'chip ' + (cls || ''); }
  function onMsg(m) {
    if ((m.t === 'hello' && m.peer) || (m.t === 'peer' && m.role === 'screen' && m.on)) { const nm = localStorage.getItem('pname'); if (nm) setTimeout(() => net && net.send({t:'name', name:nm}), 200); }
    if (m.t === 'hello' || m.t === 'peer') { if (m.t === 'hello' ? m.peer : m.role === 'screen') screenOn = m.t === 'hello' ? m.peer : m.on; setConn(screenOn ? '已連上螢幕' : '等待電腦螢幕…', screenOn ? 'ok' : ''); }
    if (m.t === 'hit' && m.miss) { flash('揮空了', '走近岩壁，螢幕準星變亮再揮'); Feel.play('miss'); return; }
    if (m.t === 'hit') {
      const ore = ORE[m.ore];
      flash(ore ? `${ore} +${m.n || 1}` : (m.hard ? '太硬了！' : '碎石'), ore ? `背包 ${ore} ${m.total || ''}` : (m.near ? '碎石帶著光…附近有礦' : ''), !!ore);
      if (!m.miss) { Feel.play('swing', m.s ?? 0.7); Feel.buzz(Math.round(20 + 60 * (m.s ?? 0.7))); }   // 碰到岩面的那一下
      if (ore) { Feel.play('ore', m.ore); Feel.buzz([30, 40, 60, 40, 90]); }
      else if (m.prog != null) { Feel.play('crack', m.prog); Feel.buzz([15, 25, 15]); flash(`裂開 ${Math.round(m.prog * 100)}%`, m.s < 0.45 ? '劈快一點，一下裂更多' : `再一下！`, false); }
      else if (m.hard) { Feel.play('hard'); Feel.buzz(80); } else Feel.play('rubble');
    }
    if (m.t === 'prox') prox = +m.d;
    if (m.t === 'tap') { Feel.play('hard'); Feel.buzz(25); }
    if (m.t === 'me') renderPanel(m);
    if (m.t === 'dust') dustStart(m);
    if (m.t === 'mode') { mode = m.mode; }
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
  $('zero').onclick = () => { calibrate(); lastQ = null; net && net.send({t:'recenter'}); if (navigator.vibrate) navigator.vibrate(20); flash('已歸零', '手機現在指的方向＝正前方'); };
  function sendLook(now) {
    if (!qNow || !q0 || now - lastLook < (now - fastAt < 300 ? 14 : 33)) return;   // 揮的時候送快一點（約 70 次／秒），鎬尖碰撞才準
    let r = qmul(qinv(q0), qNow); if (r[3] < 0) r = r.map(v => -v);
    const frozen = now < freezeUntil ? 1 : 0;
    if (lastQ && !frozen && now - lastLook < 500 && Math.abs(r[0] - lastQ[0]) + Math.abs(r[1] - lastQ[1]) + Math.abs(r[2] - lastQ[2]) < 0.002) return;   // 沒動也每 0.5 秒送一次，螢幕才知道手機還在
    lastLook = now; lastQ = r; net && net.send({t:'q', q:r.map(v => +v.toFixed(4)), f:frozen, ts:Math.round(now)});
  }

  // ---- 感測 → 手勢 ----
  let accMax = 0, gyroMax = 0, motionSeen = false;
  function onMotion(e) {
    const a = e.accelerationIncludingGravity || {}, r = e.rotationRate || {}, now = e.__t != null ? e.__t : performance.now();
    if (a.x == null) return;
    if (!motionSeen) { motionSeen = true; $('motionWarn').classList.add('hidden'); }
    const lin = e.acceleration && e.acceleration.x != null ? e.acceleration : null, s = {t:now, ax:a.x, ay:a.y, az:a.z, rx:r.beta || 0, ry:r.gamma || 0, rz:r.alpha || 0};
    if (lin) { s.lx = lin.x; s.ly = lin.y; s.lz = lin.z; }   // 手機直接給不含重力的加速度：比自己濾準
    if (rec) { rec.push([Math.round(now - rec.t0), +s.ax.toFixed(2), +s.ay.toFixed(2), +s.az.toFixed(2), Math.round(s.rx), Math.round(s.ry), Math.round(s.rz)]); if (now - rec.t0 > 5000) stopRec(); }
    const gyro = Math.hypot(s.rx, s.ry, s.rz); if (gyro > 250) freezeUntil = now + 200; if (gyro > 150) fastAt = now;   // 只有揮鎬這種快動作才鎖視角；轉手機看四周通常 < 200°/s
    if (qNow) s.up = rot(qNow, [0, 1, 0])[2];   // 手機頂端朝上的程度（1＝直立朝上、0＝水平、-1＝朝下）：分辨「劈下去」和「舉起來」
    const ev = det.push(s);
    // 數值面板
    const la = Math.abs(Math.hypot(s.ax, s.ay, s.az) - 9.81); accMax = Math.max(accMax * 0.96, la); gyroMax = Math.max(gyroMax * 0.96, gyro);
    $('mAcc').style.setProperty('--v', Math.min(100, accMax / 40 * 100) + '%'); $('vAcc').textContent = accMax.toFixed(0);
    $('mGyro').style.setProperty('--v', Math.min(100, gyroMax / 900 * 100) + '%'); $('vGyro').textContent = gyroMax.toFixed(0);
    if (ev && ev.type === 'weak') { flash('再用力一點', '像拿鎬一樣，從肩膀高度用力往下劈'); net && net.send({t:'weak'}); }
    else if (ev) {
      net && net.send({t:'g', type:ev.type, dir:ev.dir, s:+ev.strength.toFixed(2)});
      Feel.play('whoosh', ev.strength);   // VR：揮的時候只有破風聲；鎬尖真的碰到岩面，電腦回 hit 才響、才震
      flash(ev.strength > 0.85 ? '重擊！' : ev.strength > 0.45 ? '揮鎬！' : '輕敲', `力道 ${Math.round(ev.strength * 100)}%` + (ev.strength < 0.45 ? '・劈快一點更有力' : ''));
      $('power').style.setProperty('--v', Math.round(ev.strength * 100) + '%'); $('power').classList.remove('on'); void $('power').offsetWidth; $('power').classList.add('on'); clearTimeout(window.__pwT); window.__pwT = setTimeout(() => $('power').classList.remove('on'), 900);
      $('last').textContent = `${ev.type}/${ev.dir}・加速度峰值 ${ev.peakAcc}・角速度峰值 ${ev.peakGyro}`;
    }
    sendLook(now);
  }
  let flashT = null;
  function flash(big, small, ore) { const f = $('flash'); $('flashBig').textContent = big; $('flashSmall').textContent = small || ''; f.classList.add('pop'); f.classList.toggle('ore', !!ore); clearTimeout(flashT); flashT = setTimeout(() => f.classList.remove('pop'), 220); }

  // ---- 圓形搖桿：上下＝前進後退、左右＝轉向；放開自動回中 ----
  (() => {
    const el = $('stick'), knob = $('knob'); let id = null, last = {x:0, y:0}, sentAt = 0;
    const send = (x, y, force) => { const now = performance.now(); if (!force && now - sentAt < 33) return; if (!force && Math.abs(x - last.x) < 0.03 && Math.abs(y - last.y) < 0.03) return; sentAt = now; last = {x, y}; net && net.send({t:'move', x:+x.toFixed(2), y:+y.toFixed(2)}); };
    const at = e => { const r = el.getBoundingClientRect(), R = r.width / 2; let dx = (e.clientX - r.left - R) / (R * 0.72), dy = (e.clientY - r.top - R) / (R * 0.72); const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
      knob.style.transform = `translate(${dx * R * 0.72}px, ${dy * R * 0.72}px)`;
      // 中間 12% 是死區；之後用平滑曲線（推一點點＝慢慢走，推到底＝全速），比線性好控制
      const m = Math.min(1, l), k = m < 0.12 ? 0 : Math.pow((m - 0.12) / 0.88, 1.4) / (m || 1); send(dx * k, -dy * k); };
    el.addEventListener('pointerdown', e => { id = e.pointerId; el.setPointerCapture(id); at(e); });
    el.addEventListener('pointermove', e => { if (e.pointerId === id) at(e); });
    const up = e => { if (e.pointerId !== id) return; id = null; knob.style.transform = ''; send(0, 0, true); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  })();
  $('mode') && ($('mode').onclick = () => {});
  // 測試用：點一下就送一次往下劈（用來確認連線和挖掘，正式玩法還是揮手機）
  $('tapDig').onclick = () => { net && net.send({t:'g', type:'swing', dir:'down', s:0.8}); flash('揮鎬！', '（按鈕測試）'); Feel.unlock(); Feel.play('swing', 0.8); Feel.buzz(15); };

  // ---- 錢包和站點面板：收購站賣礦、鍛造坊選材／淬火／放棄、新礦區 ----
  let ST = null;
  const act = m => { net && net.send(Object.assign({t:'act'}, m)); Feel.buzz(10); };
  function renderPanel(m) {
    ST = m; const me = m.me, R = m.rules, el = $('panel'); if (!me) return;
    $('pGold').textContent = me.gold; $('pFrag').textContent = me.frag ? `碎片 ${me.frag}` : ''; $('pPick').textContent = `${me.pick.name}・力量 ${me.stats.power.toFixed(2)}`;
    let h = '';
    if (m.station === 'sell' && R) {
      h = '<h3>收購站</h3>' + [1, 2, 3, 4].map(t => `<div class="row"><span class="nm">${R.names[t]} × ${me.ore[t]}</span><span>${R.price[t]} 金/顆</span><button data-a="sell" data-ore="${t}" data-n="1" ${me.ore[t] ? '' : 'disabled'}>賣 1</button><button class="go" data-a="sell" data-ore="${t}" data-n="all" ${me.ore[t] ? '' : 'disabled'}>全賣</button></div>`).join('');
    } else if (m.station === 'forge' && R) {
      const f = me.forge;
      if (m.forge === 'hammer') h = `<h3>錘擊附魔 +${f ? f.q : 0}</h3><p class="fine">光圈縮到中間時劈下去。下一錘爆炸機率約 ${f ? Math.round(f.fail * 100) : 0}%。<br>爆了材料全沒、退四分之一當碎片。</p><button class="go" data-a="quench">淬火（收手、鎖定）</button><button data-a="abort">放棄這把</button>`;
      else if (m.forge === 'cut') h = '<h3>切割輪廓</h3><p class="fine">手機像方向盤左右傾，讓火花沿著大螢幕的白線走。往裡切太深會永久缺一塊。</p>';
      else if (m.forge === 'edge') h = '<h3>開刃研磨</h3><p class="fine">手機左右轉＝砂輪位置，頂端往前壓＝壓力。太燙會裂開，抬起來降溫。</p>';
      else if (m.forge === 'quench') h = '<h3>淬火定型</h3><p class="fine">把手機頂端朝下插進水桶，拿穩 1 秒。</p>';
      else if (f) h = `<h3>鍛造坊</h3><p class="fine">你有一把鍛到一半的${R.material[f.mat].name}（+${f.q}）。</p><button class="go" data-a="forgeResume">繼續鍛造</button><button data-a="abort">放棄（退碎片）</button>`;
      else h = '<h3>鍛造坊・選鋼胚</h3><p class="fine">鋼胚的礦決定鎬的等級；碎片可以抵金幣。</p>' + [1, 2, 3, 4].map(t => { const mt = R.material[t], can = me.ore[t] >= mt.ore && me.gold + me.frag >= mt.gold;
        return `<div class="row"><span class="nm">${mt.name}<br><small>${mt.ore} 顆${R.names[t]}＋${mt.gold} 金</small></span><button class="go" data-a="forgeStart" data-mat="${t}" ${can ? '' : 'disabled'}>鍛造</button></div>`; }).join('');
    }
    if (m.region) h += `<button class="go" data-a="region">前往新礦區「${m.region}」</button>`;
    el.innerHTML = h; el.classList.toggle('hidden', !h);
  }
  $('panel').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
    if (d.a === 'sell') act({a:'sell', ore:+d.ore, n:d.n === 'all' ? 'all' : +d.n});
    else if (d.a === 'forgeStart') act({a:'forgeStart', mat:+d.mat});
    else if (d.a === 'abort') { if (confirm('放棄這把？會退回四分之一的價值當碎片')) act({a:'abort'}); }
    else act({a:d.a}); });

  // ---- 卡住了：按住 1 秒回大廳（按住才算，避免揮的時候誤觸）----
  (() => { const b = $('home'); let tm = null;
    const on = e => { e.preventDefault(); b.classList.add('hold'); tm = setTimeout(() => { tm = null; b.classList.remove('hold'); net && net.send({t:'home'}); flash('回到村子', '右邊收購站賣礦・左邊鍛造坊打鎬'); Feel.buzz(40); }, 1000); };
    const off = () => { if (tm) clearTimeout(tm); tm = null; b.classList.remove('hold'); };
    b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off); })();

  // ---- 靠近礦：像蓋格計數器，越近滴得越快（Android 會跟著輕震）----
  let prox = -1, lastTick = 0;
  setInterval(() => { const now = performance.now(); if (!(prox > 0 && prox < 3.5) || dust) return;
    if (now - lastTick > 140 + prox * 260) { lastTick = now; Feel.play('tick', 1 - prox / 3.5); Feel.buzz(8); } }, 40);

  // ---- 吹灰：挖到比較稀有的礦時，礦上蓋著一層岩灰。5 秒內對手機吹氣（或手指來回擦）吹乾淨，多拿一顆 ----
  let dust = null;
  function dustStart(m) {
    dust = {id:m.id, p:0, t0:performance.now(), last:performance.now(), sent:0, rubX:null, whoosh:0};
    $('dustOre').textContent = (ORE[m.ore] || '礦') + ' 上面蓋著岩灰，吹乾淨多拿一顆';
    $('micOn').classList.toggle('hidden', Feel.micOn); $('dustBar').style.width = '0%'; $('dust').classList.remove('hidden');
  }
  function dustEnd(ok) {
    if (!dust) return; net && net.send({t:'blow', id:dust.id, ok});
    if (ok) { Feel.play('clean'); Feel.buzz([20, 30, 20, 30, 120]); flash('吹乾淨了！', '多拿一顆', true); }
    dust = null; $('dust').classList.add('hidden');
  }
  $('micOn').onclick = async () => { $('micOn').textContent = '開啟中…'; const ok = await Feel.micStart(); $('micOn').textContent = ok ? '麥克風已開' : '麥克風沒開成功：用手指擦'; if (ok) setTimeout(() => $('micOn').classList.add('hidden'), 600); };
  $('rub').addEventListener('pointermove', e => { if (!dust) return; if (dust.rubX != null) dust.p += Math.min(40, Math.abs(e.clientX - dust.rubX)) / 1400; dust.rubX = e.clientX; });
  $('rub').addEventListener('pointerup', () => { if (dust) dust.rubX = null; });
  setInterval(() => { if (!dust) return; const now = performance.now(), dt = (now - dust.last) / 1000; dust.last = now;
    const r = Feel.micRead(); if (r && r.blowing) { dust.p += dt / 1.1; if (now - dust.whoosh > 160) { dust.whoosh = now; Feel.play('whoosh', dust.p); } }
    dust.p = Math.min(1, dust.p); $('dustBar').style.width = Math.round(dust.p * 100) + '%';
    if (now - dust.sent > 100) { dust.sent = now; net && net.send({t:'blowp', id:dust.id, p:+dust.p.toFixed(2)}); }
    if (dust.p >= 1) dustEnd(true); else if (now - dust.t0 > 5000) dustEnd(false); }, 33);

  // ---- 錄一段原始感測傳給電腦（調手勢門檻用）----
  $('rec').onclick = () => { rec = []; rec.t0 = performance.now(); $('rec').textContent = '錄製中…請揮幾下'; };
  function stopRec() { const data = rec; rec = null; $('rec').textContent = '錄 5 秒動作傳到電腦'; for (let i = 0; i < data.length; i += 80) net && net.send({t:'rec', part:i / 80, last:i + 80 >= data.length, d:data.slice(i, i + 80)}); flash('已傳到電腦', `${data.length} 筆感測`); }

  // 測試用：讓自動測試直接灌感測資料
  window.__phone = {get q0() { return q0; }, rel:() => qNow && q0 ? qmul(qinv(q0), qNow) : null, orient:(a, b, g) => { orient = {a, b, g, ok:true}; qNow = quatOf(a, b, g); if (!q0) calibrate(); lastLook = 0; sendLook(performance.now()); }, freeze:ms => { freezeUntil = performance.now() + ms; }, feed: arr => { const b = performance.now() - (arr[0] ? arr[0].t : 0) + 400; arr.forEach(s => onMotion({__t:b + s.t, accelerationIncludingGravity:{x:s.ax, y:s.ay, z:s.az}, rotationRate:{beta:s.rx, gamma:s.ry, alpha:s.rz}})); }, get net() { return net; }, get dust() { return dust; }, get prox() { return prox; }, get panel() { return ST; }};
})();
