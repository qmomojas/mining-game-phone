// node tests/gesture.test.mjs
import {createRequire} from 'module'; const require = createRequire(import.meta.url);
const {GestureDetector, synth} = require('../web/js/gesture.js');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const run = (samples, keepWeak) => { const d = new GestureDetector(), ev = []; for (const s of samples) { const e = d.push(s); if (e && (keepWeak || e.type !== 'weak')) ev.push(e); } return ev; };
let e = run(synth('swing-down')); ok(e.length === 1 && e[0].type === 'swing' && e[0].dir === 'down', 'swing down -> 1 swing/down ' + JSON.stringify(e));
e = run(synth('swing-side')); ok(e.length === 1 && e[0].type === 'swing' && e[0].dir === 'side', 'swing side -> 1 swing/side ' + JSON.stringify(e));
{ const d = new GestureDetector({jab:true}), ev = []; for (const x of synth('jab')) { const r = d.push(x); if (r) ev.push(r); } ok(ev.length === 1 && ev[0].type === 'jab', 'jab (when enabled) -> 1 jab ' + JSON.stringify(ev)); }
ok(run(synth('jab')).length === 0, 'jab off by default -> nothing');
e = run(synth('wobble')); ok(e.length === 0, 'wobbling the phone -> nothing ' + JSON.stringify(e));
e = run(synth('walk')); ok(e.length === 0, 'walking with phone -> nothing');
const weak = run(synth('swing-down', 0, 60, 0.6))[0], strong = run(synth('swing-down', 0, 60, 1.3))[0];
ok(weak && strong && strong.strength > weak.strength, 'harder swing -> more strength ' + (weak && weak.strength.toFixed(2)) + ' < ' + (strong && strong.strength.toFixed(2)));
// 連揮三下（每下間隔 500ms）要算三下
let seq = []; for (let i = 0; i < 3; i++) seq = seq.concat(synth('swing-down', i * 900));
ok(run(seq).length === 3, 'three swings -> 3 events');
// 30Hz 低取樣也要抓得到
ok(run(synth('swing-down', 0, 30)).length === 1, 'swing at 30Hz sampling');
// 力道不夠的揮：要回報 weak，提醒玩家
const soft = run([...synth('swing-down', 0, 60, 0.35), ...synth('rest', 1000), ...synth('rest', 2000)], true); ok(soft.length === 1 && soft[0].type === 'weak', 'too-soft swing -> weak ' + JSON.stringify(soft.map(e => e.type)));
ok(run(synth('wobble'), true).length === 0 && run(synth('walk'), true).length === 0, 'wobble/walk -> no weak either');
// 使用者實拍的動作：劈下去再舉回來＝只算一下；連劈兩次＝兩下
const cr = run(synth('chop-return')); ok(cr.length === 1 && cr[0].dir === 'down', 'chop then lift back -> 1 swing ' + JSON.stringify(cr.map(e => e.dir)));
const two = run([...synth('chop-return'), ...synth('chop-return', 3000)]); ok(two.length === 2, 'two chops -> 2 swings, got ' + two.length);
// 使用者回報：從膝蓋開始，先舉起來再劈 → 舉起來那下被當成挖。手機姿態（up）要讓「舉」不算、「劈」才算
{ const out = []; let t = 0, up = 0.1; const dt = 1000 / 60, push = (n, f) => { for (let i = 0; i < n; i++, t += dt) out.push(Object.assign({t, ax:0, ay:9.81, az:0, rx:0, ry:0, rz:0, up}, f(i / n))); };
  push(20, () => ({}));
  push(18, u => { const b = Math.sin(u * Math.PI); up = 0.1 + 0.85 * u; return {rx:480 * b, az:-16 * b, up}; });   // 舉起來
  push(10, () => ({}));
  const tChop = t; push(14, u => { const b = Math.sin(u * Math.PI); up = 0.95 - 0.9 * u; return {rx:-620 * b, az:18 * b, up}; });   // 劈下去
  push(30, () => ({}));
  const e = run(out); ok(e.length === 1 && e[0].t >= tChop, 'raise then chop -> 1 dig, at the chop ' + JSON.stringify(e.map(x => [x.dir, Math.round(x.t), Math.round(tChop)]))); }
process.exit(fail ? 1 : 0);
