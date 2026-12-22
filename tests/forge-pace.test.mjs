import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Run the live controller and its 2D fallback with identical input, timing and wheel drift.
function workshop(file, name) {
  const ctx = {
    Math:Object.assign(Object.create(Math), {random:() => 0.25}),
    innerWidth:1280, innerHeight:720, devicePixelRatio:1, addEventListener() {},
  };
  runInNewContext(readFileSync(new URL('../web/js/' + file, import.meta.url), 'utf8'), ctx);
  const g = new Proxy({}, {get:() => () => ({addColorStop() {}})});
  return ctx[name].make({getContext:() => g, classList:{add() {},remove() {}}});
}
const workshop3d = () => workshop('forge3d.js', 'ForgeScene');
const workshop2d = () => workshop('forgeui.js', 'ForgeUI');
const pose = (pitch = 0, yaw = 0, roll = 0) => ({rel:{pitch,yaw,roll}});

function play(ui, step, hz, input) {
  ui.begin(step, {pace:'quick'});
  for (let i = 0; i <= 8 * hz; i++) {
    ui.input(input(i / hz, ui.state));
    const event = ui.frame(1 / hz);
    if (!event) continue;
    const result = {event:{...event}, elapsed:ui.state.t};
    assert.equal(ui.frame(1 / hz), null);
    ui.close();
    return result;
  }
  assert.fail(step + ' did not finish');
}

test('five-second cuts reward active corrections, and deep cuts leave a notch', () => {
  const idle = play(workshop3d(), 'cut', 60, () => pose());
  // React to the last reading, imperfectly, instead of looking ahead at wheel motion.
  const track = (t, st) => pose(0, 0, st.jit * 12);
  const good = play(workshop3d(), 'cut', 60, track);
  assert.deepEqual(play(workshop2d(), 'cut', 60, track), good);
  assert.ok(good.elapsed >= 5 && good.elapsed <= 5.02);
  assert.ok(good.event.acc > idle.event.acc && idle.event.acc < 0.9);
  const bad = play(workshop3d(), 'cut', 30, () => pose(0,0,0.55));
  assert.equal(bad.event.notch,true);
  assert.ok(bad.event.acc < idle.event.acc);
});

test('two controlled sweeps with a cooling break finish within seven seconds', () => {
  function pass(t) {
    if (t < 0.5 || t >= 5.5 || (t >= 2.5 && t < 3.5)) return pose();
    const pos = t < 2.5 ? (t - 0.5) / 2 : (5.5 - t) / 2;
    return pose(-0.36, (0.5 - pos) / 1.5);
  }
  for (const hz of [20, 30, 60]) {
    const good = play(workshop3d(), 'edge', hz, pass);
    assert.ok(good.event.acc > 0.9 && !good.event.cracks);
    assert.ok(good.elapsed <= 7 + 1 / hz);
    if (hz === 30) assert.deepEqual(play(workshop2d(), 'edge', hz, pass), good);
  }
  const held = () => pose(-0.5);
  const bad = play(workshop3d(), 'edge', 30, held);
  assert.deepEqual(play(workshop2d(), 'edge', 30, held), bad);
  assert.ok(bad.elapsed >= 7 && bad.elapsed < 7.04);
  assert.equal(bad.event.cracks,1);
  assert.ok(bad.event.acc < .2);
  assert.equal(play(workshop3d(), 'edge', 30, () => pose()).event.acc, 0);
});

test('hammer locks after a failed hit, and a fresh quench still needs one steady second', () => {
  for (const ui of [workshop3d(),workshop2d()]) {
    ui.begin('hammer',{pace:'quick'});
    const hit = {gesture:{s:0.65}};
    assert.equal(ui.input(hit).step,'hammer');
    ui.result({boom:true});
    assert.equal(ui.input(hit), null);
    ui.close();
    const cooled = play(ui, 'quench', 60, () => pose(-1.2));
    assert.deepEqual(cooled.event,{step:'quench',ok:true});
    assert.ok(cooled.elapsed >= 1 && cooled.elapsed < 1.02);
    const shaky = play(ui, 'quench', 30, t => pose(-1.2, t < 1 ? t * 3 : 3));
    assert.ok(shaky.elapsed >= 2 && shaky.elapsed < 3);
  }
});
