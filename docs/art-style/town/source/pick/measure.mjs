// Capture the same grip and socket coordinates used before the assets arrive.
// Feed this to build.py so Blender edits never move the VR wrist or blade.
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

function measure(art) {
  const canvas = { fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, fill() {} };
  const context = createContext({
    location: { search: '?art=' + art },
    URLSearchParams, performance,
    document: { createElement: () => ({ getContext: () => canvas }) },
  });
  context.window = context.self = context;
  for (const name of ['vendor/three-r128.min.js', 'js/grotto.js']) {
    const src = readFileSync(new URL('../../../../../web/' + name, import.meta.url), 'utf8');
    runInContext(src, context, { filename: name });
  }
  const root = new context.THREE.Group();
  context.Grotto.equip(root, { q: 4 });
  const parts = {};
  for (const name of ['ash', 'binding', 'bezel', 'tier2', 'tier3', 'tier4', 'tier5']) {
    const mesh = root.getObjectByName(name);
    const { position, color } = mesh.geometry.attributes;
    const sockets = mesh.children.filter((c) => c.name.startsWith('socket_'));
    parts[name] = {
      xyz: Array.from(position.array),
      rgb: Array.from(color.array),
      sockets: Object.fromEntries(sockets.map((s) => [s.name, s.position.toArray()])),
    };
  }
  return parts;
}

process.stdout.write(JSON.stringify({ moss: measure('moss'), dusk: measure('dusk') }));
