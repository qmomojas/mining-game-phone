// Run with node tests/grotto.test.mjs. No WebGL, npm install or network needed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

function game(art) {
  // Only the startup brush texture needs a canvas. Do not simulate a renderer.
  const ctx = { fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, fill() {} };
  const runtime = createContext({
    location: { search: '?art=' + art },
    URLSearchParams,
    performance,
    Math,
    document: { createElement: () => ({ getContext: () => ctx }) },
  });
  runtime.window = runtime.self = runtime;
  for (const name of ['vendor/three-r128.min.js', 'vendor/screen-addons.min.js', 'js/grotto.js', 'js/world.js']) {
    const source = readFileSync(new URL('../web/' + name, import.meta.url), 'utf8');
    runInContext(source, runtime, { filename: name });
  }
  return runtime;
}

// Seeded regression fixtures from main 5f58208 (after the floor constraint). Exclude colours, normals and props.
// Round proximity only: oreProx uses Math.hypot for the non-authoritative hint.
const baseline = {
  10: [
    'fbef11b8cbac94cbb967ce909535919a6f927ef8c4a84b7a96d3f0979b97c119',
    [
      [9, 0, 0, 0, 0, 0],
      [5, 0, 2, 0, 0, 0],
      [28, 0, 0, 0, 0, 0],
    ],
    'c7d4557232a3152921afdff32bb3e2a3ec6794e03acb3f5491739c7a91d688bd',
  ],
  424242: [
    '10712bb0cbb93aeb4b5e154d105632703e885f4d74ecd7e5e953f80a0887e964',
    [
      [0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0],
      [24, 0, 0, 0, 0, 0],
    ],
    'c9811c53c8ebc7758190f13d52c52f67a32aa52f405c838af6edfe08899835d5',
  ],
};
function snapshot(world, centre) {
  world.stream(centre, Infinity);
  const hash = createHash('sha256');
  for (const mesh of world.meshes) hash.update(mesh.geometry.attributes.position.array);
  for (let x = 3; x <= 11; x++) {
    for (let y = -3; y <= 5; y++) {
      for (let z = -17; z <= -8; z++) {
        const [distance, id] = world.oreProx(x, y, z);
        hash.update(JSON.stringify([world.sample(x, y, z), distance.toFixed(6), id]));
      }
    }
  }
  return hash.digest('hex');
}

// The positions are unchanged, but separately built columns must agree on
// smooth normals and contact shading at the exact same vertex on a seam.
function checkSeams(world) {
  const boundary = new Map();
  let matches = 0;
  for (const mesh of world.meshes) {
    const { position, normal, strata } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        z = position.getZ(i);
      // 0 and -7.2 are the X/Z boundaries crossed by the seed-10 route.
      if (x !== 0 && Math.abs(z + 7.2) > 1e-5) continue;
      const key = [x, position.getY(i), z].join(',');
      const lit = [normal.getX(i), normal.getY(i), normal.getZ(i), strata.getZ(i)];
      const other = boundary.get(key);
      if (!other) boundary.set(key, { mesh, lit });
      else if (mesh !== other.mesh) {
        matches++;
        assert.deepEqual(lit, other.lit, 'shared shading at ' + key);
      }
    }
  }
  assert.ok(matches > 0);
}

function checkWorld({ THREE, MineWorld }, seed) {
  const make = () => MineWorld.makeWorld(new THREE.Scene(), { seed, viewChunks: 1 });
  const centre = new THREE.Vector3(6.88, 1.94, -10.27);
  const strikes = [
    [7.96, 1.11, -11.93],
    [7.96, 1.11, -11.93],
    [7.18, -1, -14.35],
  ];
  const run = (world, action) => strikes.map((p) => world[action](new THREE.Vector3(...p), 1.15, 1.17, 0.7));
  const world = make();
  const before = snapshot(world, centre);
  if (seed === 10) checkSeams(world);
  const result = run(world, 'carve');
  const after = snapshot(world, centre);
  if (seed === 10) checkSeams(world);
  const mined = result.map((hit) => [hit.solid, hit.hard, ...hit.mined.slice(1)]);
  assert.deepEqual([before, mined, after], baseline[seed], 'baseline for seed ' + seed);
  const replay = make();
  assert.deepEqual(run(replay, 'replay'), result);
  assert.equal(snapshot(replay, centre), after, 'replayed mesh, densities and ore hints');
}

function checkKit({ THREE, Grotto }) {
  const scene = new THREE.Scene();
  const decor = Grotto.landscape(scene, [], () => 0.1, 7.2);
  const geometry = (m) => (m.geometry.index ?? m.geometry.attributes.position).count / 3;
  for (const m of scene.children.filter((m) => m.isInstancedMesh)) {
    assert.ok(geometry(m) <= (m.name === 'arch' ? 1500 : 300), 'instance budget for ' + m.name);
  }
  // Feed one known ore-bearing triangle to the visual layer, independent of camera culling.
  const exposed = (fresh, id) => {
    const items = [];
    decor.decorate(
      items,
      new Float32Array(9),
      0,
      1,
      1,
      1,
      new THREE.Vector3(0, 0, 1),
      id,
      fresh,
      0.01,
      () => [0, id],
      [],
    );
    return items.some((item) => item[0] === id);
  };
  for (let id = 1; id <= 4; id++) {
    assert.equal(exposed(false, id), false, 'no whole vein before breaking the surface');
    assert.equal(exposed(true, id), true, 'exposed vein');
  }
  const group = new THREE.Group();
  const forge = Grotto.equip(group);
  const sections = Grotto.target.map((row) => row.slice());
  sections[2][2] -= 8;
  forge.cut(sections);
  const cut = Grotto.blade(sections).attributes.position.array;
  assert.notDeepEqual(cut, Grotto.blade().attributes.position.array);
  let previous = 0;
  for (let level = 1; level <= 5; level++) {
    forge.quality(level);
    let count = 0,
      retained = false;
    group.traverseVisible((m) => {
      if (!m.isMesh) return;
      count += geometry(m);
      const positions = m.geometry.attributes.position.array;
      if (positions.length === cut.length && positions.every((v, i) => v === cut[i])) retained = true;
    });
    assert.ok(retained, 'preserve the cut at quality ' + level);
    assert.ok(count > previous && count <= 8000, 'additive quality and equipment budget');
    previous = count;
  }
}

// Wrist and forward tip measured on 5f58208, before any asset requests.
function checkGrip({ THREE, Grotto }, art) {
  const body = new THREE.Group();
  const pick = Grotto.equip(body, { tier: 4, q: 3 });
  const head = body.getObjectByName('forged-steel');
  const geometry = head.geometry;
  const box = new THREE.Box3().setFromObject(body);
  const grip = box.getCenter(new THREE.Vector3());
  grip.y = box.min.y + (box.max.y - box.min.y) * 0.3;
  const expected = art === 'moss' ? [0.020809, -0.1132, 0.167429] : [0.027309, -0.1132, 0.167429];
  assert.ok(grip.distanceTo(new THREE.Vector3(...expected)) < 1e-6, 'unchanged wrist');
  const turn = new THREE.Group();
  turn.add(body);
  body.position.copy(grip).negate();
  turn.rotation.y = -Math.PI / 2;
  const tip = new THREE.Vector3(0, 0, Infinity);
  const v = new THREE.Vector3();
  turn.updateMatrixWorld(true);
  body.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const position = mesh.geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      if (v.y > box.max.y - grip.y - 0.25 && v.z < tip.z) tip.copy(v);
    }
  });
  const point = art === 'moss' ? [0.168429, 0.2582, -0.289809] : [0.168429, 0.2982, -0.283309];
  assert.ok(tip.distanceTo(new THREE.Vector3(...point)) < 1e-6, 'forward tip in wrist coordinates');
  for (let tier = 0; tier < 5; tier++)
    for (const q of [0, 1, 2, 3, 4, 9]) {
      pick.update({ tier, q });
      assert.equal(head.geometry, geometry);
      assert.equal(head.material.uniforms.tier.value, tier);
      assert.equal(head.material.uniforms.detail.value, Math.min(q, 4) / 4);
      for (let level = 2; level <= 5; level++)
        assert.equal(body.getObjectByName('tier' + level).visible, level <= q + 1);
    }

  const detailed = { back: new Float32Array(41).fill(0.04), edge: new Float32Array(31).fill(-0.06) };
  for (const trace of [detailed, null]) {
    pick.finish(trace, true);
    const position = head.geometry.attributes.position;
    const first = new THREE.Vector3().fromBufferAttribute(position, 0).applyMatrix4(head.matrixWorld);
    assert.ok(first.distanceTo(tip) < 1e-6, 'the actual cut must preserve the measured tip');
    assert.ok(position.count > geometry.attributes.position.count);
    let triangles = 0;
    body.traverseVisible((m) => {
      if (m.isMesh) triangles += (m.geometry.index ?? m.geometry.attributes.position).count / 3;
    });
    assert.ok(triangles < 8000);
  }
  pick.finish(null, false);
  assert.deepEqual(head.geometry.attributes.position.array, geometry.attributes.position.array);
}

// Optional CPU-side budget guard. Real measurements come from tools/grotto-review.py.
// Reserve all chips, spores and all visible equipped parts regardless of pose.
function sweep({ THREE, MineWorld, Grotto }, art) {
  let peakCalls = 0,
    peakTriangles = 0,
    views = 0;
  const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.05, 26);
  const pick = new THREE.Group();
  Grotto.equip(pick);
  for (const seed of [10, 424242, 324, 14, 12345]) {
    const scene = new THREE.Scene(),
      world = MineWorld.makeWorld(scene, { seed });
    for (const pos of [
      { x: 0, y: 1.7, z: 6 },
      { x: 0, y: 1.75, z: 0 },
      ...world.worms.slice(0, 2).map((w) => w[15]),
    ]) {
      camera.position.copy(pos);
      world.stream(camera.position, Infinity);
      scene.updateMatrixWorld();
      for (let i = 0; i < 16; i++)
        for (const pitch of [0, 0.5, -0.8]) {
          camera.rotation.set(pitch, (i * Math.PI) / 8, 0, 'YXZ');
          camera.updateMatrixWorld();
          scene.onBeforeRender(null, null, camera);
          const frustum = new THREE.Frustum().setFromProjectionMatrix(
            new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
          );
          let calls = 2,
            triangles = 48 * 8;
          function count(obj) {
            if (!obj.isMesh && !obj.isPoints) return;
            calls++;
            if (obj.isMesh)
              triangles +=
                ((obj.geometry.index ?? obj.geometry.attributes.position).count / 3) *
                (obj.isInstancedMesh ? obj.count : 1);
          }
          pick.traverseVisible(count);
          scene.traverseVisible((obj) => {
            if (obj.geometry && (!obj.frustumCulled || frustum.intersectsObject(obj))) count(obj);
          });
          views++;
          peakCalls = Math.max(calls, peakCalls);
          peakTriangles = Math.max(triangles, peakTriangles);
        }
    }
  }
  console.log(art, { views, peakCalls, peakTriangles });
  assert.ok(peakCalls <= 60 && peakTriangles <= 80000);
}

for (const art of ['moss', 'dusk']) {
  const runtime = game(art);
  for (const seed of Object.keys(baseline)) checkWorld(runtime, Number(seed));
  checkKit(runtime);
  checkGrip(runtime, art);
  if (process.argv.includes('--sweep')) sweep(runtime, art);
  console.log('PASS', art, 'terrain, ore, strikes, replay, visibility, quality and mesh budgets');
}
