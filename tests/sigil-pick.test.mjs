import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext, runInContext } from 'node:vm';
import { readFileSync } from 'node:fs';

function scene(art) {
  const ctx = { fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, fill() {} };
  const env = createContext({
    URLSearchParams, location: { search: '?art=' + art },
    document: { createElement: () => ({ getContext: () => ctx }) },
  });
  env.window = env.self = env;
  for (const path of ['vendor/three-r128.min.js', 'js/grotto.js']) {
    runInContext(readFileSync(new URL('../web/' + path, import.meta.url), 'utf8'), env);
  }
  return env;
}

for (const art of ['moss', 'dusk']) test(art + ' forge imprints preserve saved cuts, sockets and the VR strike point', () => {
  const env = scene(art);
  const { Grotto, THREE } = env;
  const body = new THREE.Group();
  const tool = Grotto.equip(body);
  const head = body.getObjectByName('forged-steel');
  const mark = body.getObjectByName('forge-mark');
  const vertices = mesh => mesh.geometry.attributes.position.array;
  const iron = vertices(head);
  const trace = {
    back: Array.from({ length: 41 }, (_, i) => i % 2 ? -0.025 : 0.021),
    edge: Array.from({ length: 31 }, (_, i) => i % 3 ? -0.016 : 0.003),
  };

  // Reproduce the forwardmost vertex rule with the same quarter-turn as game.js.
  body.rotation.y = -Math.PI / 2;
  function tip() {
    body.updateMatrixWorld(true);
    const points = [];
    body.traverse(mesh => {
      if (!mesh.isMesh) return;
      const p = mesh.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        points.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld));
      }
    });
    const minY = Math.max(...points.map(v => v.y)) - 0.25;
    return points.filter(v => v.y > minY).reduce((a, b) => b.z < a.z ? b : a).toArray();
  }

  const originalTip = tip();
  const seals = new Set();
  assert.equal(mark.visible, false);
  let forged;
  for (const sigil of ['echo', 'rift', 'star']) {
    const pick = { tier: 2, q: 0, sigil, trace, cut: 0.89, edge: 0.57, attrs: {} };
    Grotto.setPick(body, pick);
    assert.equal(mark.visible, true);
    seals.add(vertices(mark).join(','));
    assert.notDeepEqual(vertices(head), iron);
    if (forged) assert.deepEqual(vertices(head), forged);
    forged = vertices(head);
    const plain = vertices(mark).length;
    Grotto.setPick(body, { ...pick, attrs: { power: 1 } });
    assert.ok(vertices(mark).length > plain, 'an attribute adds its own band');
    let previous = 0;
    for (let level = 1; level <= 5; level++) {
      tool.quality(level);
      let calls = 0, triangles = 0;
      body.traverseVisible(node => {
        if (node.isMesh) {
          calls++;
          triangles += vertices(node).length / 9;
        }
      });
      assert.ok(triangles > previous && triangles <= 8000);
      assert.ok(calls <= 10, 'reuse the inlay draw');
      previous = triangles;
      assert.deepEqual(vertices(head), forged);
      assert.deepEqual(tip(), originalTip);
    }
  }
  assert.equal(seals.size, 3);
  Grotto.setPick(body, { tier: 0, q: 0 });
  assert.equal(mark.visible, false);
  assert.deepEqual(vertices(head), iron);
  Grotto.setPick(body, { tier: 1, q: 1, notch: true });
  assert.notDeepEqual(vertices(head), iron);
  assert.notDeepEqual(vertices(head), forged);
  env.__game = { me: { pick: { trace } } };
  Grotto.finishPick({ back: trace.back.map(v => v + .00002), edge: trace.edge });
  assert.deepEqual(vertices(head), forged, 'the saved arc takes precedence over the unrounded local trace');
  Grotto.finishPick(null);
  assert.deepEqual(vertices(head), forged);
  assert.deepEqual(tip(), originalTip);
});
