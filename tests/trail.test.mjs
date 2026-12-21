import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { constants, createContext, runInContext } from 'node:vm';
import { pickStats, START_PICK } from '../worker/game.js';

// Use client density and raycasts without streaming meshes or starting WebGL.
const runtime = createContext(constants.DONT_CONTEXTIFY);
runtime.Grotto = { rock() {}, landscape() { return {}; } };
for (const file of ['vendor/three-r128.min.js', 'js/world.js', 'js/trail.js']) {
  const source = readFileSync(new URL('../web/' + file, import.meta.url), 'utf8');
  runInContext(source, runtime, { filename: file });
}
const { MineWorld, Trail, THREE } = runtime;
const stats = pickStats(START_PICK);

function spawn(world) {
  const { x, y, z } = Trail.landing(world);
  assert.ok(world.sample(x, y - .46, z) > 0, 'spawn above a tunnel');
  assert.ok(world.sample(x, y + 1.62, z) < 0, 'spawn inside rock');
  for (const stationX of [-4, 4]) {
    assert.ok(Math.hypot(x - stationX, z - 10.5) >= 2.6, 'spawn triggers station');
  }
  return { feet: y, eye: new THREE.Vector3(x, y + 1.62, z) };
}

test('landing avoids tunnels without dropping the player into a station', () => {
  for (const seed of [13, 29, 30, 66]) spawn(MineWorld.makeWorld({}, { seed }));
});

// Seed 2 needs extended scouting. Seed 10 has copper near the surface.
// Seed 66 has an attractive vein across a drop and a walkable alternative.
for (const seed of [2, 10, 66]) {
  test(`starter guidance leads to a real copper face in world ${seed}`, () => {
    const world = MineWorld.makeWorld({}, { seed });
    const { feet, eye } = spawn(world);
    const scan = extended => Trail.scan(world, eye, feet, stats, 1, extended);
    const local = scan(false), options = scan(true);
    const first = options.find(f => f.b.t === 1);
    assert.ok(first, 'no starter copper found');
    for (const t of [.2, .4, .6, .8]) {
      const { x, z } = eye.clone().lerp(first.p, t);
      assert.ok(world.sample(x, feet - .62, z) > 0, 'first copper route crosses a drop');
    }
    for (const f of [...local, ...options]) {
      assert.ok(stats.tier >= stats.need[f.b.t], 'starter pick cannot harvest this tier');
      assert.ok(f.count > 0);
      assert.ok(world.sample(f.point.x, f.point.y, f.point.z) > 0, 'target cell is air');
      const dir = f.point.clone().sub(eye).normalize();
      const hit = world.raycast(eye, dir, eye.distanceTo(f.point) + .35);
      assert.ok(hit && hit.p.distanceTo(f.p) < .2, 'marker is not on the nearest wall');
    }
    if (seed === 10) assert.ok(local.some(f => f.b.t === 1));
  });
}

test('mined cells stop attracting guidance after live replay and cold restore', () => {
  const seed = 10;
  const world = MineWorld.makeWorld({}, { seed });
  const { feet, eye } = spawn(world);
  // This vein includes the protected floor cell used in ore.test.mjs.
  const first = Trail.scan(world, eye, feet, stats, 1)
    .find(f => f.b.t === 1 && Math.hypot(f.b.x - 9, f.b.z + 12.6) < 1);
  assert.ok(first);
  const cold = MineWorld.makeWorld({}, { seed });
  const floor = { x: 9, y: .5, z: -12.6 };
  const before = world.sample(9, 0, -12.6);
  assert.equal(world.replay(floor, .39, 4, .5).mined[1], 1);
  cold.restore(floor, .39, 4, .5);
  assert.equal(world.sample(9, 0, -12.6), before);
  let remaining = world.oreTarget(first.b, feet);
  assert.equal(remaining.count, first.count - 1, 'intact floor must not imply intact ore');
  while (remaining) {
    // Replay another player's digs at known cells rather than simulating controls.
    const { point, count } = remaining;
    const p = { ...point, y: Math.max(point.y, feet + .3) };
    const hit = world.replay(p, 1.2, 5.45, .7);
    cold.restore(p, 1.2, 5.45, .7);
    assert.ok(hit.mined[1] > 0);
    remaining = world.oreTarget(first.b, feet);
    assert.ok(!remaining || remaining.count < count);
  }
  for (const w of [world, cold]) {
    assert.equal(Trail.face(w, eye, feet, first.b), null);
    const next = Trail.scan(w, eye, feet, stats, 1, true);
    assert.ok(next.some(f => f.b.t === 1), 'no alternative copper target');
    assert.ok(next.every(f => f.b.x !== first.b.x || f.b.z !== first.b.z));
  }
});

test('a pit between the village and a counter gives a safe return point in reach', () => {
  const world = MineWorld.makeWorld({}, {seed: 66});
  const home = Trail.landing(world);
  for (const x of [-4, 4]) {
    const st = {x, z:10.5, y:4};
    while (st.y > world.YB && world.sample(x, st.y, st.z) <= .02) st.y -= .05;
    const side = Trail.counter(world, st, home);
    assert.ok(side);
    assert.ok(Math.hypot(x-side.x, st.z-side.z) < 2.6 && Math.abs(st.y-side.y) < 2);
    assert.ok(world.sample(side.x, side.y-.46, side.z) > .02);
    assert.ok(world.sample(side.x, side.y+1.62, side.z) < 0);
  }
  const hall = MineWorld.makeWorld({}, {seed:11});
  assert.equal(Trail.counter(hall, {x:-4, y:0, z:10.5}, Trail.landing(hall)), null);
});
