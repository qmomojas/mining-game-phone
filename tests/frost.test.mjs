// Run with Node alone. Count the exported primitives, not Blender's viewport estimates.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const kit = new URL('../web/assets/frost/', import.meta.url);
function inspect(name, sockets = []) {
  const file = readFileSync(new URL(name + '.glb', kit));
  assert.equal(file.toString('ascii', 0, 4), 'glTF');
  assert.equal(file.readUInt32LE(4), 2);
  assert.equal(file.readUInt32LE(8), file.length);
  const doc = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  const node = doc.nodes.find((n) => n.name === name);
  for (const socket of sockets) {
    const child = node.children.map((id) => doc.nodes[id]).find((n) => n.name === socket);
    assert.ok(child && child.mesh === undefined, socket);
  }
  const primitives = doc.meshes[node.mesh].primitives;
  assert.equal(primitives.length, 1);
  const [{ attributes, indices }] = primitives;
  const count = doc.accessors[attributes.POSITION].count;
  for (const attr of ['NORMAL', 'COLOR_0', '_GLOW']) assert.equal(doc.accessors[attributes[attr]].count, count);
  assert.equal(doc.textures, undefined);
  const triangles = doc.accessors[indices].count / 3;
  console.log(name, triangles);
  return triangles;
}
for (const name of ['catkin', 'tassel', 'rosette', 'briar', 'mica', 'scree']) assert.ok(inspect(name) <= 300);
assert.ok(inspect('gantry') <= 1500);
const grip = inspect('handle', ['socket_head']);
const clamp = inspect('clamp', ['socket_gem', 'socket_ornament_2', 'socket_ornament_3', 'socket_ornament_5']);
const hub = inspect('hub', ['socket_ornament_4']);
const other = ['glove', 'strip', 'etch', 'core', 'filigree'].reduce((n, name) => n + inspect(name), 0);
// Reserve up to 200 cross sections with six faces and one luminous strip per segment.
assert.ok(grip + clamp + hub + other + 199 * 14 + 8 <= 8000);
const image = readFileSync(new URL('shale.png', kit));
assert.equal(image.readUInt32BE(16), 1024);
assert.equal(image.readUInt32BE(20), 1024);
console.log('PASS frost modules, sockets, material channels and triangle budgets');
