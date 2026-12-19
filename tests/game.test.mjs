// 伺服器規則：賣礦、記帳、吹灰、鍛造擲骰與爆炸、淬火後的礦鎬能力
import * as G from '../worker/game.js';
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail = 1; };
let s = 42; const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
const p = G.newPlayer('abcdefghij12', '阿明');
let r = G.creditMined(p, [0, 3, 0, 0, 0], () => 0.99); ok(p.ore[1] === 2 && r.got[1] === 2, '挖到 3 格銅頁石 → 2 顆 ' + p.ore[1]);
r = G.creditMined(p, [0, 0, 1, 0, 0], () => 0.99); ok(p.ore[2] === 1 && r.dust && r.dust.t === 2, '挖到翠晶 → 1 顆、蓋岩灰');
ok(G.blow(p, r.dust.id, true) === 2 && p.ore[2] === 2, '吹乾淨 → 多一顆');
ok(G.blow(p, r.dust.id, true) === 0, '同一個岩灰不能吹兩次');
r = G.sell(p, 1, 'all'); ok(r.gold === 12 && p.gold === 12 && p.ore[1] === 0, '賣 2 顆銅頁石 → 12 金幣');
ok(G.sell(p, 1, 1).err, '沒有礦不能賣');
ok(G.forgeStart(p, 1).err, '礦不夠不能鍛');
p.ore[2] = 50; p.gold = 5000;
ok(G.forgeStart(p, 2).ok && p.ore[2] === 44 && p.gold === 4910, '選翠晶：扣 6 顆、90 金幣');
ok(G.forgeHammer(p, 1, rnd).err, '還沒切割不能錘');
ok(G.forgeCut(p, 0.9, false).ok && G.forgeEdge(p, 0.8, 0).ok, '切割、開刃');
let q = 0, boom = null; for (let i = 0; i < 30 && !boom; i++) { const h = G.forgeHammer(p, 0.8, rnd); if (h.boom) boom = h; else q = h.q; }
ok(boom && boom.frag > 0 && !p.forge && p.frag === boom.frag, `一直錘最後會爆（爆在 +${boom && boom.q}），退碎片 ${boom && boom.frag}`);
// 爆炸率隨品質上升
const f = {q:0, cut:0.8, edge:0.8}; const pf = [0, 2, 4, 6, 8].map(q => G.failChance({...f, q}, 0.7)); ok(pf.every((v, i) => !i || v > pf[i - 1]), '品質越高越容易爆 ' + pf.join(' '));
ok(G.failChance({...f, q:4}, 1) < G.failChance({...f, q:4}, 0), '敲得準比較不會爆');
// 統計：+3 之前收手的成功率
let wins = 0; for (let k = 0; k < 2000; k++) { const t = G.newPlayer('zzzzzzzzzz' + k, 'x'); t.ore[2] = 99; t.gold = 99999; G.forgeStart(t, 2); G.forgeCut(t, 0.8); G.forgeEdge(t, 0.8, 0); let b = false; for (let i = 0; i < 3 && !b; i++) b = !!G.forgeHammer(t, 0.7, rnd).boom; if (!b) wins++; }
ok(wins / 2000 > 0.6 && wins / 2000 < 0.9, `敲到 +3 的成功率 ${(wins / 20).toFixed(1)}%（不能太簡單也不能太難）`);
// 淬火 → 新鎬比鐵鎬強
p.ore[3] = 20; p.gold = 9999; G.forgeStart(p, 3); G.forgeCut(p, 0.9); G.forgeEdge(p, 0.9, 0); s = 7; G.forgeHammer(p, 0.9, () => 0.99);
r = G.forgeQuench(p); ok(r.ok && p.pick.tier === 3 && r.stats.power > G.pickStats(G.START_PICK).power * 1.5, `淬火 → ${p.pick.name} 力量 ${r.stats.power}`);
ok(G.oreCapacity(1) > 100000 && G.oreCapacity(1) !== G.oreCapacity(2), '每座礦的總量跟種子有關 ' + G.oreCapacity(1));
ok(G.nextWorldId('w1') === 'w1-2' && G.nextWorldId('w1-2') === 'w1-3', '下一座礦的名字');
{ const n = G.newPlayer('hardhardhard', 'x'); G.creditMined(n, [0, 0, 0, 4, 4], () => 0.9); ok(n.ore[3] === 0 && n.ore[4] === 0, '鐵鎬挖到熔晶、虹晶也拿不到（要更好的鎬）'); }
process.exit(fail);
