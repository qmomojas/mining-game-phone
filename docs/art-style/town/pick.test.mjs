// Run with node docs/art-style/town/pick.test.mjs. No WebGL, npm install or network needed.
import assert from 'node:assert/strict';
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
    const source = readFileSync(new URL('../../../web/' + name, import.meta.url), 'utf8');
    runInContext(source, runtime, { filename: name });
  }
  return runtime;
}

// Wrist and forward tip measured on e9d77d1, before any asset requests.
function checkGrip({ THREE, Grotto }, art) {
  const body = new THREE.Group();
  const pick = Grotto.equip(body);
  const head = body.getObjectByName('forged-steel');
  assert.equal(head.material.uniforms.tier.value,0);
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
      Grotto.setPick(body, { tier, q });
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


for (const art of ['moss', 'dusk']) {
  checkGrip(game(art), art);
  console.log('PASS', art, 'tier, quality, wrist, VR tip and detailed cuts');
}
