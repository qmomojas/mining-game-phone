// 礦燈只標出面前的岩面。遊戲仍由玩家下鎬、伺服器結算，帶路不改動岩壁。
(function (root) {
  const T = root.THREE;
  function footing(world, x, y, z) {
    return [[0,0],[.36,0],[-.36,0],[0,.36],[0,-.36]].every(([dx,dz]) =>
      world.sample(x+dx,y-.34,z+dz) > .02 && world.sample(x+dx,y+.34,z+dz) < 0 &&
      world.sample(x+dx,y+1,z+dz) < 0 && world.sample(x+dx,y+1.85,z+dz) < 0);
  }

  // 部分種子有坑道穿過村口。先試原出生點，再找離村口近的穩固地面。
  function landing(world) {
    for (let r = 0; r <= 8; r++) {
      for (let i = -r; i <= r; i++) {
        for (const [x,z] of [[i,6-r],[-i,6+r],[-r,6-i],[r,6+i]]) {
          if (z <= 7 && footing(world,x,0,z)) return {x, y:.12, z};
        }
      }
    }
    return {x:0, y:.12, z:6};
  }

  // 若村口和櫃台被裂谷隔開，回村改落在櫃台旁。只搜站點的互動範圍。
  function counter(world, station, origin) {
    if (Math.abs(origin.y-station.y) < 1 && levelPath(world,origin,origin.y,station)) return null;
    for (const r of [2,1.7,1.35]) for (let i = 0; i < 16; i++) {
      const angle = (i % 2 ? 1 : -1) * Math.ceil(i/2) * Math.PI/8;
      const x = station.x + r*Math.sin(angle), z = station.z - r*Math.cos(angle);
      for (const rise of [0, .4, -.4, .8, -.8, 1.2, -1.2]) {
        const y = station.y + rise;
        if (footing(world,x,y,z)) return {x,y:y+.12,z};
      }
    }
    return null;
  }

  // 有時視線穿過狹縫，身體卻會卡在石階。讓玩家先敲眼前真正擋路的岩石。
  function barrier(world, eye, feet, toward) {
    const dir = toward.clone().sub(eye);
    dir.y = 0;
    dir.normalize();
    for (const height of [.45, .9, 1.4]) {
      const origin = eye.clone(); origin.y = feet + height;
      const wall = world.raycast(origin, dir, 3.3);
      if (!wall) continue;
      const v = wall.p.sub(eye).normalize();
      const hit = world.raycast(eye, v, 3.7);
      if (hit) return {p:hit.p.addScaledVector(v,-.08), d:hit.t};
    }
    return null;
  }

  function face(world, eye, feet, b) {
    const vein = world.oreTarget(b, feet);
    if (!vein) return null;
    const point = new T.Vector3().copy(vein.point);
    const v = point.clone().sub(eye), d = v.length();
    if (d < .1) return null;
    v.normalize();
    const hit = world.raycast(eye, v, d + .35);
    if (!hit || hit.p.y < feet - .55 || hit.p.y > feet + 3.1) return null;
    const cover = Math.max(0, d - hit.t);
    return {b, point, p:hit.p.addScaledVector(v, -.1), d:hit.t, cover, count:vein.count};
  }

  // 靠近礦之前若得跳下深坑，優先找同一層的其他礦面。只在主動帶路時查路線。
  function levelPath(world, eye, feet, p) {
    const dx = p.x - eye.x, dz = p.z - eye.z, length = Math.hypot(dx,dz);
    for (let d = .45; d < length - 1.45; d += .45) {
      if (world.sample(eye.x + dx*d/length, feet - .62, eye.z + dz*d/length) <= .02) return false;
    }
    return true;
  }

  // 每次按下帶路才擴大探勘範圍。日常閃光只顯示靠近岩面的礦。
  function scan(world, eye, feet, stats, tier, extended = false, omit) {
    const places = [], radius = extended ? 38 : 26;
    const list = world.blobsNear(eye.x, eye.z, radius)
      .filter(b => stats.tier >= stats.need[b.t] && b !== omit &&
        b.y + b.rad + .25 > feet - .43 && b.y - b.rad - .25 < feet + 2.85)
      .map(b => ({b, d:eye.distanceTo(b)}))
      .sort((a,b) => a.d - b.d);
    for (const {b} of list) {
      const f = face(world, eye, feet, b);
      if (!f || f.d > 26 || f.cover > (extended ? 21 : b.rad + 2.4)) continue;
      // 同礦種下偏好大型礦團與站著就能開挖的高度。
      f.score = (tier && b.t !== tier ? 60 : 0) + f.d + f.cover * 4.8 -
        Math.min(25, f.count) * .9 + (f.p.y < feet + .28 ? 8 : 0);
      if (extended && !levelPath(world, eye, feet, f.p)) f.score += 80;
      places.push(f);
    }
    return places.sort((a,b) => a.score - b.score);
  }

  const $ = id => document.getElementById(id);
  function write(id, text) {
    const el = $(id);
    if (el.textContent !== text) el.textContent = text;
  }
  function task(goal, me) {
    if (me?.forge) return {kind:'forge', title:'繼續鍛造', detail:'工坊保存了你的鋼胚', progress:.8};
    if (!goal) return {kind:'ore', title:me ? '深層探勘' : '探索礦坑', detail:me ? '尋找下一道礦脈' : '跟著金色閃光前進', progress:1};
    const {name, tier, have, need, cost, budget, oreName, mineLeft, canSell, ready} = goal;
    const title = tier === 1 ? '打造第一把銅頁鎬' : '打造' + name;
    if (ready) return {kind:'forge',title, detail:'材料齊了，去鍛造坊',progress:1};
    if (canSell) return {kind:'sell',title,detail:'留 ' + need + ' 顆' + oreName + '，賣餘礦換金幣',progress:.85};
    const progress = have / Math.max(have + mineLeft, 1);
    return {kind:'ore', title, detail:oreName + ' ' + have + ' / ' + (have + mineLeft) +
      (budget < cost && have + mineLeft > need ? '　留 ' + need + ' 顆鍛造' : ''), progress:progress*.85};
  }
  let last = '';
  function draw(state, action, hint, near, locked, send) {
    const key = [state.title, state.detail, action, hint, near, locked].join('|');
    if (key === last) return;
    last = key;
    write('chapter', {ore:'探勘',sell:'交易',forge:'鍛造'}[state.kind] + '　／　礦工手札');
    write('objective', state.title);
    write('progressText', state.detail);
    $('trailBar').firstElementChild.style.width = Math.round(state.progress*100) + '%';
    $('lead').lastElementChild.textContent = action;
    $('guide').classList.toggle('travelling', locked);
    write('focusPrompt', hint);
    $('focusPrompt').classList.toggle('hit', near);
    send({t:'trail', text:state.detail, action, near});
  }
  root.Trail = {landing, counter, barrier, scan, face, task, draw, reset() { last = ''; }};
})(globalThis);
