// 遊戲規則（伺服器決定的部分）：玩家帳本、賣礦、吹灰加成、鍛造擲骰、礦鎬能力。
// 純函式、不碰儲存；Cloudflare 的 World（worker/index.js）和本機開發伺服器（dev/server.mjs）共用同一份。
// 原則（docs/decisions/0002、0006）：金幣、礦、鍛造成敗與屬性一律由這裡決定；手機只回報動作的精準度。

export const ORE_NAMES = [null, '銅頁石', '翠晶', '熔晶', '虹晶'];
export const PRICE = [0, 6, 20, 55, 150];                 // 收購價（金幣／顆）
// 鍛造選材：用哪種礦當鋼胚，要幾顆礦、多少金幣；材質決定礦鎬的等級與基礎力量
export const MATERIAL = [
  {tier:0, name:'鐵鎬', power:1.0, ore:0, gold:0},          // 新手鎬，不能鍛
  {tier:1, name:'銅頁鎬', power:1.18, ore:8, gold:30},
  {tier:2, name:'翠晶鎬', power:1.4, ore:6, gold:90},
  {tier:3, name:'熔晶鎬', power:1.7, ore:5, gold:240},
  {tier:4, name:'虹晶鎬', power:2.1, ore:4, gold:600},
];
// 挖得動的礦：熔晶要翠晶鎬以上、虹晶要熔晶鎬以上
export const NEED_TIER = [0, 0, 0, 2, 3];
export const ATTRS = [
  {k:'power', name:'力量', max:8},     // 每級 +6% 裂痕
  {k:'sharp', name:'鋒利', max:6},     // 對硬礦的折損少 8%/級
  {k:'luck', name:'幸運', max:6},      // 每級 +7% 機會多掉一顆
  {k:'wide', name:'寬刃', max:4},      // 挖岩壁範圍 +6%/級
];
export const START_PICK = {tier:0, name:'鐵鎬', q:0, base:1, attrs:{}, cut:0.7, edge:0.7};

export function newPlayer(pid, name) {
  return {pid, name: cleanName(name) || '礦工' + crypto.randomUUID().slice(0, 4).toUpperCase(), gold:0, frag:0, ore:[0, 0, 0, 0, 0], cells:[0, 0, 0, 0, 0],
    pick:{...START_PICK, attrs:{}}, forge:null, dust:null, sold:0, forged:0, exploded:0, created:Date.now()};
}
export function cleanName(s) {
  if (typeof s !== 'string') return '';
  return Array.from(s.replace(/[<>&"'\x60\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim()).slice(0, 12).join('');
}
export const validPid = s => typeof s === 'string' && /^[a-z0-9]{10,32}$/.test(s);

// 給客戶端看的玩家資料（不含鍛造的內部亂數狀態）
export function view(p) {
  const f = p.forge && {mat:p.forge.mat, sigil:p.forge.sigil, trace:p.forge.trace, step:p.forge.step, cut:p.forge.cut, edge:p.forge.edge, q:p.forge.q, attrs:p.forge.attrs, spent:p.forge.spent, cost:hammerCost(p.forge), fail:failChance(p.forge, 0.6)};
  return {pid:p.pid, name:p.name, gold:p.gold, frag:p.frag, ore:p.ore, pick:p.pick, forge:f, sold:p.sold, forged:p.forged, exploded:p.exploded, dust:p.dust && p.dust.exp >= Date.now() ? {id:p.dust.id, t:p.dust.t} : null, stats:pickStats(p.pick)};
}

// 礦鎬能力：客戶端用來算裂痕、範圍、掉礦（伺服器也用同一份算掉礦）
export function pickStats(pick) {
  const a = pick.attrs || {}, m = MATERIAL[pick.tier] || MATERIAL[0];
  const craft = 0.85 + 0.3 * ((pick.cut ?? 0.7) + (pick.edge ?? 0.7)) / 2;   // 切割、開刃做得好，基礎更強
  return {tier:pick.tier, power:+(m.power * craft * (1 + 0.04 * (pick.q || 0)) * (1 + 0.06 * (a.power || 0))).toFixed(3),
    sharp:(a.sharp || 0) * 0.08, luck:(a.luck || 0) * 0.07 + (pick.sigil === 'star' ? .20 : 0),
    wide:(a.wide || 0) * 0.06, need:NEED_TIER};
}

// ---- 挖到礦：用挖掉的礦格子數記帳（兩格一顆，挖到一點就算一顆），幸運會多掉；稀有礦會蓋岩灰 ----
export function creditMined(p, mined, rnd, now = Date.now()) {
  const got = [0, 0, 0, 0, 0]; let dust = null; const st = pickStats(p.pick);
  for (let t = 1; t <= 4; t++) {
    const c = Math.max(0, Math.min(60, mined[t] | 0)); if (!c) continue;
    if (st.tier < NEED_TIER[t]) continue;              // 鎬不夠好：這種礦敲碎了也拿不到
    const before = Math.ceil(p.cells[t] / 2); p.cells[t] += c; let n = Math.ceil(p.cells[t] / 2) - before;
    if (n > 0 && rnd() < st.luck) n += 1;
    p.ore[t] += n; got[t] = n;
    if (n > 0 && t >= 2 && !dust) dust = p.dust = {id:Math.floor(rnd() * 1e9), t, exp:now + 8000};
  }
  return {got, dust};
}
export function blow(p, id, ok, now = Date.now()) {
  const d = p.dust; if (!d || d.id !== id || typeof ok !== 'boolean') return 0;
  p.dust = null; if (!ok || now > d.exp) return 0;
  p.ore[d.t] += 1; return d.t;
}

// ---- 賣礦 ----
export function sell(p, t, n) {
  if (!Number.isInteger(t) || t < 1 || t > 4) return {err:'沒有這種礦'};
  if (n !== 'all' && (!Number.isSafeInteger(n) || n < 1)) return {err:'數量必須是正整數'};
  n = n === 'all' ? p.ore[t] : Math.min(p.ore[t], n); if (!n) return {err:'背包裡沒有' + ORE_NAMES[t]};
  p.ore[t] -= n; const g = n * PRICE[t]; p.gold += g; p.sold += g;
  return {ore:t, n, gold:g};
}

// ---- 鍛造：選材 → 切割 → 開刃 → 錘擊（可重複，會爆）→ 淬火 ----
// 每一錘的失敗率：品質越高越危險；切得準、磨得好、這一錘敲得準，都會降低
export function failChance(f, prec) {
  const q = f.q, craft = ((f.cut ?? 0.5) + (f.edge ?? 0.5)) / 2, cracks = f.cracks || 0;
  const p = (0.03 + 0.06 * q + 0.012 * q * q) * (1.35 - 0.6 * prec) * (1.25 - 0.5 * craft) * (1 + 0.12 * cracks);
  return Math.min(0.9, Math.max(0.01, +p.toFixed(3)));
}
export function hammerCost(f) { const m = MATERIAL[f.mat]; return {gold:Math.round(m.gold * 0.15 * (1 + f.q * 0.5)), ore:1}; }

export function forgeStart(p, mat, sigil = 'echo') {
  if (!['echo','rift','star'].includes(sigil)) return {err:'請選擇有效的鎬印'};
  if (!Number.isInteger(mat) || mat < 1 || mat >= MATERIAL.length) return {err:'選一種礦當鋼胚'};
  const m = MATERIAL[mat];
  if (p.forge) return {err:'已經在鍛造了'};
  if (p.ore[mat] < m.ore) return {err:`要 ${m.ore} 顆${ORE_NAMES[mat]}`};
  const useFrag = Math.min(p.frag, m.gold);          // 碎片可以抵金幣
  if (p.gold + useFrag < m.gold) return {err:`要 ${m.gold} 金幣`};
  p.ore[mat] -= m.ore; p.frag -= useFrag; p.gold -= m.gold - useFrag;
  p.forge = {mat, sigil, step:'cut', cut:null, edge:null, cracks:0, q:0, attrs:{}, spent:m.gold + m.ore * PRICE[mat], t0:Date.now()};
  return {ok:true, frag:useFrag};
}
const validScore = v => Number.isFinite(v) && v >= 0 && v <= 1;
// Cosmetic contour only. Bounded samples cannot change a price, score or roll.
function contour(trace) {
  const arc = (a,n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
  if (!arc(trace?.back,41) || !arc(trace?.edge,31)) return null;
  const clip = d => +Math.min(.054,Math.max(-.068,d)).toFixed(4);
  return {back:trace.back.map(clip), edge:trace.edge.map(clip)};
}
export function forgeCut(p, acc, notch, trace) {
  const f = p.forge; if (!f || f.step !== 'cut') return {err:'現在不是切割'};
  if (!validScore(acc) || (notch !== undefined && typeof notch !== 'boolean')) return {err:'切割資料有誤'};
  f.trace = contour(trace);
  f.cut = +(acc * (notch ? 0.85 : 1)).toFixed(3); f.notch = !!notch; f.step = 'edge'; return {ok:true, cut:f.cut};
}
export function forgeEdge(p, acc, cracks) {
  const f = p.forge; if (!f || f.step !== 'edge') return {err:'現在不是開刃'};
  if (!validScore(acc) || !Number.isSafeInteger(cracks) || cracks < 0) return {err:'開刃資料有誤'};
  f.edge = +acc.toFixed(3); f.cracks = Math.min(5, cracks); f.step = 'hammer'; return {ok:true, edge:f.edge};
}
// 錘擊：伺服器擲骰。成功＝品質 +1、隨機加一個屬性；失敗＝整把爆炸，退四分之一的價值當碎片
export function forgeHammer(p, prec, rnd) {
  const f = p.forge; if (!f || f.step !== 'hammer') return {err:'現在不是錘擊'};
  if (!validScore(prec)) return {err:'錘擊資料有誤'};
  const c = hammerCost(f); if (p.gold < c.gold) return {err:`這一錘要 ${c.gold} 金幣`}; if (p.ore[f.mat] < c.ore) return {err:`這一錘要 1 顆${ORE_NAMES[f.mat]}`};
  p.gold -= c.gold; p.ore[f.mat] -= c.ore; f.spent += c.gold + c.ore * PRICE[f.mat];
  const pf = failChance(f, prec), roll = rnd();
  if (roll < pf) {
    const frag = Math.round(f.spent * 0.25); p.frag += frag; p.forge = null; p.exploded++;
    return {boom:true, frag, pf, q:f.q, mat:f.mat};
  }
  f.q++;
  const pool = ATTRS.filter(a => (f.attrs[a.k] || 0) < a.max);
  let a = null; if (pool.length) { a = pool[Math.floor(rnd() * pool.length)]; f.attrs[a.k] = (f.attrs[a.k] || 0) + 1; }
  return {ok:true, q:f.q, attr:a && a.k, attrName:a && a.name, pf, next:failChance(f, 0.6), cost:hammerCost(f)};
}
// 淬火：鎖定，換上新鎬（舊鎬回收，不退錢）
export function forgeQuench(p) {
  const f = p.forge; if (!f || f.step !== 'hammer') return {err:'先切割、開刃'};
  p.pick = {tier:f.mat, name:MATERIAL[f.mat].name + (f.q ? ` +${f.q}` : ''), q:f.q, base:MATERIAL[f.mat].power, attrs:f.attrs, cut:f.cut, edge:f.edge, notch:!!f.notch,
    sigil:f.sigil || 'echo', trace:f.trace || null};
  p.forge = null; p.forged++;
  return {ok:true, pick:p.pick, stats:pickStats(p.pick)};
}
export function forgeAbort(p) { if (!p.forge) return {err:'沒有在鍛造'}; const frag = Math.round(p.forge.spent * 0.25); p.frag += frag; p.forge = null; return {ok:true, frag}; }

// ---- 處理一則玩家訊息：回傳 {reply, toAll}；呼叫端負責存檔 ----
export function handle(p, m, rnd) {
  switch (m.t) {
    case 'sell': { const r = sell(p, m.ore, m.n); return {reply:{t:'sold', ...r, me:view(p)}}; }
    case 'blow': { const t = blow(p, m.id, m.ok); return {reply:{t:'blown', ore:t || 0, ok:!!t, me:view(p)}}; }
    case 'forge': {
      let r;
      if (m.a === 'start') r = forgeStart(p, m.mat, m.sigil);
      else if (m.a === 'cut') r = forgeCut(p, m.acc, m.notch, m.trace);
      else if (m.a === 'edge') r = forgeEdge(p, m.acc, m.cracks);
      else if (m.a === 'hammer') r = forgeHammer(p, m.prec, rnd);
      else if (m.a === 'quench') r = forgeQuench(p);
      else if (m.a === 'abort') r = forgeAbort(p);
      else r = {err:'不認得的動作'};
      const out = {reply:{t:'forged', a:m.a, ...r, me:view(p)}};
      if (r.boom) out.toAll = {t:'news', txt:`💥 ${p.name} 的${MATERIAL[r.mat].name}在 +${r.q} 炸了`};
      if (m.a === 'quench' && r.ok && r.pick.q >= 3) out.toAll = {t:'news', txt:`🔨 ${p.name} 鍛出了 ${r.pick.name}`};
      return out;
    }
  }
  return null;
}

// ---- 新礦區接棒：估這座礦總共有多少礦格子（跟 web/js/world.js 的礦藏產生方式一樣），剩兩成就開下一座 ----
export function oreCapacity(seed, RMAX = 220, CW = 7.2) {
  let cells = 0; const C3 = 0.6 ** 3, n = Math.ceil(RMAX / CW) + 1;
  for (let cz = -n; cz <= n; cz++) for (let cx = -n; cx <= n; cx++) {
    let s = ((cx * 73856093) ^ (cz * 19349663) ^ (seed * 83492791)) >>> 0 || 1; const r = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
    const mx = (cx + 0.5) * CW, mz = (cz + 0.5) * CW, far = Math.min(1, Math.sqrt(mx * mx + mz * mz) / RMAX);
    const k = 2 + (r() < 0.5 ? 1 : 0) + (r() < far ? 1 : 0);
    for (let q = 0; q < k; q++) { const x = cx * CW + 0.8 + r() * (CW - 1.6), z = cz * CW + 0.8 + r() * (CW - 1.6); r(); const rad = 0.8 + r() * 0.9 + far * 0.5;
      if (Math.sqrt(x * x + z * z) > RMAX - rad - 1) continue; r(); cells += 4.18879 * rad * rad * rad / C3; }
  }
  return Math.round(cells * 0.6);   // 大約四成在洞裡（空氣）挖不到
}
export function nextWorldId(id) {
  const m = /^(.*?)-(\d+)$/.exec(id);
  const next = m ? `${m[1]}-${BigInt(m[2]) + 1n}` : `${id}-2`;
  // 世界名最多 32 字元，接棒遇到滿長名稱時另取新名，隨同舊世界的紀錄一起存。
  return next.length <= 32 ? next : 'w-' + crypto.randomUUID().replaceAll('-', '').slice(0, 28);
}
