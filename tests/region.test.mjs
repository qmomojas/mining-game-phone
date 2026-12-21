// 新礦區接棒：全服挖掉八成以上，就開下一座（只開一次），大家都收到通知；報到時也會知道
import {worldMessage, regionLeft} from '../worker/worldcore.js';
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail = 1; };
const meta = {id:'w1', seed:1, n:0, mined:[0, 0, 0, 0, 0], cap:100}, players = {}, all = [], mine = [];
const io = {meta, me:{}, ore:{assess:() => [0,10,0,0,0]}, getPlayer:async pid => players[pid] && JSON.parse(JSON.stringify(players[pid])), savePlayer:async p => { players[p.pid] = JSON.parse(JSON.stringify(p)); },
  commitCarve:async (v, next, p) => { await io.savePlayer(p); Object.assign(meta, next); }, send:o => mine.push(o), toOthers:o => all.push(o), toAll:o => all.push(o)};
await worldMessage(io, {t:'hello', pid:'testplayer01', name:'阿明'});
ok(mine[0].t === 'me' && mine[0].rules && mine[0].me.gold === 0, '報到 → 收到自己的帳本和規則');
for (let i = 0; i < 9; i++) await worldMessage(io, {t:'carve', x:1, y:1, z:1, R:1, pw:2, ry:0.7, mined:[0, 10, 0, 0, 0]});
ok(meta.next === 'w1-2' && all.filter(o => o.t === 'region').length === 1, `挖掉 90% → 開新礦區 ${meta.next}（只通知一次）`);
ok(players.testplayer01.ore[1] === 45, '挖到的礦記在玩家帳上 ' + players.testplayer01.ore[1]);
mine.length = 0; await worldMessage(io, {t:'hello', pid:'testplayer01'}); ok(mine.some(o => o.t === 'region' && o.next === 'w1-2'), '之後報到的人也會知道新礦區');
ok(Math.abs(regionLeft(meta) - 0.1) < 1e-9, '剩一成');
process.exit(fail);
