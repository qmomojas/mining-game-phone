// 吹氣偵測：雜訊（吹氣）要算、講話/哼歌（有音高）不算、太小聲不算
import {createRequire} from 'module'; const require = createRequire(import.meta.url);
const Feel = require('../web/js/feel.js');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail = 1; };
const SR = 48000, N = 1024;
function spec(td) { const M = N / 2, out = new Float32Array(M); for (let k = 0; k < M; k++) { let re = 0, im = 0; for (let n = 0; n < N; n++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / N), a = 2 * Math.PI * k * n / N; re += td[n] * w * Math.cos(a); im -= td[n] * w * Math.sin(a); } out[k] = (re * re + im * im) / N; } return out; }
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1;
const blow = new Float32Array(N); let lp = 0; for (let i = 0; i < N; i++) { lp += (rnd() - lp) * 0.5; blow[i] = lp * 0.6; }
const voice = new Float32Array(N); for (let i = 0; i < N; i++) { const t = i / SR; voice[i] = 0.3 * (Math.sin(2 * Math.PI * 180 * t) + 0.5 * Math.sin(2 * Math.PI * 360 * t) + 0.3 * Math.sin(2 * Math.PI * 540 * t)); }
const quiet = blow.map(v => v * 0.05);
const b = Feel.blowFrame(blow, spec(blow), SR, 0.01), v = Feel.blowFrame(voice, spec(voice), SR, 0.01), q = Feel.blowFrame(quiet, spec(quiet), SR, 0.01);
ok(b.blowing, `blowing noise -> blowing (rms ${b.rms.toFixed(3)}, flat ${b.flat.toFixed(2)})`);
ok(!v.blowing, `voice/hum -> not blowing (rms ${v.rms.toFixed(3)}, flat ${v.flat.toFixed(2)})`);
ok(!q.blowing, `quiet noise -> not blowing (rms ${q.rms.toFixed(3)})`);
process.exit(fail);
