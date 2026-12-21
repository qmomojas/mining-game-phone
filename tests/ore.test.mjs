import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {oreIndex} from '../worker/ore.js';

const source = readFileSync(new URL('../web/js/world.js', import.meta.url), 'utf8');

// Separate browser globals per client. A non-null scene selects the full
// Float32 terrain and real replay path, without ever rendering a mesh.
function client(seed) {
  const context = {
    Math,
    THREE:{Vector3:class {}},
    Grotto:{rock() {}, landscape() { return {}; }},
  };
  runInNewContext(source, context);
  return context.MineWorld.makeWorld({}, {seed});
}

function check(world, servers, c) {
  const [x, y, z, r, power, ry] = c;
  const mined = Array.from(world.replay({x, y, z}, r, power, ry).mined);
  for (const server of servers) {
    // Storage can fail between the quote and commit. Retrying must be safe.
    assert.deepEqual(server.assess(c), mined, `seed ${world.seed} at ${c}`);
    assert.deepEqual(server.assess(c), mined, 'uncommitted assessment mutated ore');
    server.record(c);
  }
  return mined;
}

test('interleaved worlds match client replay on both sides of chunk seams and after cold restore', () => {
  const games = [10, 424242].map(seed => ({world:client(seed), servers:[oreIndex(seed)]}));
  // One pass leaves some cells partly eroded and others exhausted.
  const digs = [
    [7.96, 1.11, -11.93, 1.15, 1.17, 0.7],
    [-25.8, 2.4, 7.2, 1.2, 8, 0.7],
    [7.2, 7.2, -16.2, 1.2, 8, 0.7],
    [-8.4, -11.4, -13.2, 1.2, 8.58, 0.7],
    [-28.8, 1.2, 25.2, 1.2, 8, 0.7],
    [-24, 2.4, -21.6, 1.2, 8, 0.7],
    [217.2, -12, -3, 2.2, 8, 0.5],
    [219, -12, -3, 2.2, 8, 0.5], // crosses the finite world boundary
  ];
  function pass() {
    return digs.map(c => games.map(({world, servers}) => check(world, servers, c)));
  }
  const first = pass();
  assert.deepEqual(first[1][0], [0, 1, 5, 0, 0]);
  assert.deepEqual(first[2][1], [0, 0, 0, 6, 0]);
  assert.deepEqual(first[3][0], [0, 0, 0, 0, 6]);
  assert.ok(first[6][1][1] > 0);

  for (const {world, servers} of games) {
    const cold = oreIndex(world.seed);
    cold.recordPage(digs.slice(0, 3).flat());
    cold.recordPage(digs.slice(3).flat());
    servers.push(cold);
  }
  const second = pass();
  assert.deepEqual(second[0][0], [0, 2, 0, 0, 0]);
  assert.deepEqual(second[2][1], [0, 0, 0, 4, 0]);
  pass(); // Both restored and continuously running servers have new commits.
});

test('floor strikes neither accumulate weak damage nor pay twice for an intact floor', () => {
  const world = client(10), servers = [oreIndex(10)];
  const weak = [9, 0.5, -12.6, 0.39, 2, 0.5];
  const strong = [9, 0.5, -12.6, 0.39, 4, 0.5];
  const before = world.sample(9, 0, -12.6);
  assert.ok(before > 0);
  for (let i = 0; i < 3; i++) assert.deepEqual(check(world, servers, weak), [0, 0, 0, 0, 0]);
  assert.deepEqual(check(world, servers, strong), [0, 1, 0, 0, 0]);
  const cold = oreIndex(10);
  cold.recordPage([weak, weak, weak, strong].flat());
  servers.push(cold);
  assert.deepEqual(check(world, servers, strong), [0, 0, 0, 0, 0]);
  assert.equal(world.sample(9, 0, -12.6), before);
});

test('a live hit can touch a deferred column before the first render', () => {
  const world = client(10);
  for (let x = -100; x < 100; x += 4) for (let z = 20; z < 120; z += 2) {
    world.restore({x, y:-3, z}, 1.15, 1.17, 0.7);
  }
  const hit = [{x:7.96, y:1.11, z:-11.93}, 1.15, 1.17, 0.7];
  world.restore(...hit);
  assert.equal(world.loaded, 0);
  assert.deepEqual(Array.from(world.replay(...hit).mined), [0, 2, 0, 0, 0]);
  assert.equal(world.loaded, 2);
  assert.deepEqual(Array.from(world.replay(...hit).mined), [0, 0, 0, 0, 0]);
});
