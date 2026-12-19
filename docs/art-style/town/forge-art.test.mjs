// Replay the same controller traces used to record the 2D UI at e9d77d1.
// Run with node docs/art-style/town/forge-art.test.mjs. No renderer, server or Git checkout needed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Hold the random sample constant within a frame. Extra visual particles must
// not alter the jitter supplied to the cutter in this test.
let sample = 0.5;
const context = {
  Math: Object.assign(Object.create(Math), { random: () => sample }),
  innerWidth: 1280,
  innerHeight: 720,
  devicePixelRatio: 1,
  addEventListener() {},
};
runInNewContext(readFileSync(new URL('../../../web/js/forge3d.js', import.meta.url), 'utf8'), context);
const dt = 1 / 32;
const pose = (pitch = 0, yaw = 0, roll = 0) => ({ rel: { pitch, yaw, roll } });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} should be near ${b}`);

function start(step, info = {}) {
  sample = 0.5;
  // Stub Canvas2D for the old overlay and the new HUD.
  const g = new Proxy({}, { get: () => () => ({ addColorStop() {} }) });
  const ui = context.ForgeScene.make({ getContext: () => g, classList: { add() {}, remove() {} } });
  assert.equal(ui.frame(dt), null);
  ui.begin(step, info);
  assert.equal(ui.step, step);
  return ui;
}

// Verify the exact completion frame, event payload and lack of duplicates.
function replay(step, frames, input, expected) {
  const ui = start(step);
  for (let i = 0; i < frames; i++) {
    ui.input(input(i));
    const event = ui.frame(dt);
    if (i + 1 < frames) assert.equal(event, null, `${step} fired early at frame ${i + 1}`);
    else assert.deepEqual({ ...event }, { step, ...expected });
  }
  const result = structuredClone(ui.state);
  assert.equal(ui.frame(dt), null);
  ui.close();
  assert.equal(ui.step, null);
  assert.equal(ui.state, null);
  assert.equal(ui.frame(dt), null);
  return result;
}

// Cutting inward for exactly 250 ms is safe. One frame longer creates a notch.
for (const [inward, acc, notch] of [
  [0, 1, false],
  [8, 0.984, false],
  [9, 0.982, true],
]) {
  replay('cut', 352, (i) => pose(0, 0, i < inward ? 0.4 : 0), { acc, notch });
}
const cut = replay(
  'cut',
  352,
  (i) => {
    sample = (((i * 13) % 17) + 0.5) / 17;
    return pose(0, 0, ((i % 17) - 8) / 34);
  },
  { acc: 0.633, notch: true },
);
assert.equal(cut.n, 351);
near(cut.devSum, 9.021857825232127);
near(cut.notch, 4.40625);
near(cut.trail[49][0], 0.3486656191626796);
near(cut.trail[49][1], 0.43455439940464224);

// A controlled pass over all twelve segments finishes before the time limit.
const smooth = replay('edge', 671, (i) => pose(-0.325, (5.5 - Math.floor(i / 56)) / 13.2), {
  acc: 1,
  cracks: 0,
});
near(smooth.heat, 0.786328125);
const damaged = replay(
  'edge',
  768,
  (i) => {
    // Overheat, lift to cool, then overheat again while grinding unevenly.
    const yaw = i < 238 ? 0.21 : 0.37 - Math.floor((i - 238) / 90) * 0.125;
    return pose(i >= 168 && i < 238 ? 0 : -0.5, yaw);
  },
  { acc: 0.132, cracks: 2 },
);
near(damaged.heat, 1.2);
assert.deepEqual([...damaged.seg], [0, 1.8, 1.8, 1.8, 1.8, 0, 1.8, 1.8, 0, 1.8, 0, 0]);

// A gesture locks timing until the server responds. Only a success raises q.
const hammer = start('hammer', { q: 2, fail: 0.2 });
function strike(frames, phase, s, prec) {
  for (let i = 0; i < frames; i++) assert.equal(hammer.frame(dt), null);
  near(hammer.state.phase, phase);
  const hit = hammer.input({ gesture: { s } });
  assert.equal(hit.step, 'hammer');
  assert.equal(hit.prec, prec);
  assert.equal(hammer.state.wait, true);
  assert.equal(hammer.input({ gesture: { s } }), null);
  for (let i = 0; i < 32; i++) hammer.frame(dt);
  near(hammer.state.phase, phase);
}
strike(0, 0, 0.65, 1);
hammer.result({}); // A rejected action releases the lock without raising q.
assert.equal(hammer.state.q, 2);
strike(4, 0.1, 0.425, 0.6);
hammer.result({ ok: true, q: 3, next: 0.35, attrName: '力量' });
assert.equal(hammer.state.q, 3);
assert.equal(hammer.state.fail, 0.35);
strike(16, 0.5, 1.1, 0.15);
hammer.result({});
strike(19, 0.975, 0.65, 0.93);
hammer.result({ boom: true });
assert.ok(hammer.state.boom);
assert.equal(hammer.state.q, 3);
hammer.frame(dt);
near(hammer.state.phase, 0.975);
hammer.close();

// Pitch and roll can both quench. An upright tool times out just after 12 s.
replay('quench', 46, () => pose(-1.1), { ok: true });
replay('quench', 49, () => pose(0, 0, 2.5), { ok: true });
replay('quench', 385, () => pose(), { ok: true, late: true });
console.log('PASS forge accuracy, heat, hammer timing, server results and quench timing');
