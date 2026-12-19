// Visual layer only. All kit dimensions and socket transforms use glTF metres.
window.Frost = (() => {
  const T = THREE,
    loader = new T.GLTFLoader(),
    kit = {};
  const names =
    'handle clamp hub etch strip core filigree glove gantry scree briar catkin rosette tassel mica'.split(' ');
  const modules = names.map(async (name) => {
    const gltf = await loader.loadAsync('assets/frost/' + name + '.glb');
    kit[name] = gltf.scene.getObjectByName(name);
  });
  const textures = new T.TextureLoader();
  let shale;
  const ready = Promise.all([
    ...modules,
    new Promise((resolve, reject) => {
      shale = textures.load('assets/frost/shale.png', resolve, undefined, reject);
    }),
  ]);
  shale.wrapS = shale.wrapT = T.RepeatWrapping;
  const palette = [0, 0xbf713f, 0x55e2aa, 0xffb037, 0xec70ff];
  const tint = (id) => new T.Color(palette[id]).convertSRGBToLinear();
  function enamel(metalness) {
    const mat = new T.MeshStandardMaterial({ vertexColors: true, metalness, roughness: 0.52 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader =
        'attribute float _glow; varying float flux;\n' +
        sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n flux = _glow;');
      sh.fragmentShader =
        'varying float flux;\n' +
        sh.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          'totalEmissiveRadiance += diffuseColor.rgb * flux;',
        );
    };
    if (metalness > 0.4) finish(mat);
    return mat;
  }

  // Fine machining marks in local space, so scratches stay attached through swings.
  function finish(mat) {
    const base = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => 'brushed-' + mat.metalness;
    mat.onBeforeCompile = (sh) => {
      base.call(mat, sh);
      sh.uniforms.grain = { value: shale };
      sh.vertexShader =
        'varying vec3 stock;\n' +
        sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n stock=position;');
      sh.fragmentShader =
        'varying vec3 stock; uniform sampler2D grain;\n' +
        sh.fragmentShader
          .replace(
            '#include <roughnessmap_fragment>',
            `
          vec4 wear=texture2D(grain,(stock.xy+stock.zy*.42)*vec2(3.,6.));
          diffuseColor.rgb*=.46+wear.b*1.06;
          diffuseColor.rgb+=vec3(.28)*smoothstep(.73,.84,wear.b);
          float roughnessFactor=roughness*(.65+.72*wear.a);`,
          )
          .replace('#include <normal_fragment_maps>', 'normal=normalize(normal+vec3(wear.rg-.5,0.)*.17);');
    };
  }

  // x, cutting edge and spine (mm). A wheel cut replaces these sections, never the quality tier.
  const target = [
    [-263, -169, -167],
    [-231, -120, -92],
    [-198, -79, -46],
    [-158, -45, -10],
    [-125, -30, 10],
    [-95, -24, 24],
    [-51, -21, 33],
    [0, -26, 36],
    [60, -19, 31],
    [112, -32, 16],
    [155, -58, -16],
    [193, -99, -95],
  ];
  function blade(sections = target, thickness = 24, angle = 32) {
    const p = [],
      colors = [],
      h = thickness / 2;
    for (const [x, y, top] of sections) {
      const run = angle ? Math.min((top - y) * 0.68, (h - 1) / Math.tan((angle * Math.PI) / 180)) : 0;
      const lip = angle ? 1 : h;
      p.push([
        [x, y, -lip],
        [x, y + run, -h],
        [x, top, -h],
        [x, top, h],
        [x, y + run, h],
        [x, y, lip],
      ]);
    }
    const pos = [];
    function tri(a, b, c, hex) {
      const col = new T.Color(hex).convertSRGBToLinear();
      for (const v of [a, b, c]) {
        pos.push(...v);
        colors.push(col.r, col.g, col.b);
      }
    }
    for (let i = 1; i < p.length; i++)
      for (let j = 0; j < 6; j++) {
        const a = p[i - 1],
          b = p[i],
          k = (j + 1) % 6,
          color = angle && (j === 0 || j >= 4) ? 0xc7d5e2 : 0x526177;
        tri(a[j], a[k], b[k], color);
        tri(a[j], b[k], b[j], color);
      }
    for (const cap of [p[0].slice().reverse(), p[p.length - 1]])
      for (let i = 1; i < 5; i++) tri(cap[0], cap[i], cap[i + 1], 0x788799);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geo.scale(0.001, 0.001, 0.001);
    geo.computeVertexNormals();
    return geo;
  }

  function inlay(sections = target, thickness = 24) {
    const pos = [];
    for (let i = 1; i < sections.length; i++) {
      const [a, b] = [sections[i - 1], sections[i]];
      if (Math.min(Math.abs(a[0]), Math.abs(b[0])) < 90 || Math.min(a[2] - a[1], b[2] - b[1]) < 12) continue;
      const vertex = ([x, , y], inset) => pos.push(x, y - inset, thickness / 2 + 0.3);
      vertex(a, 7);
      vertex(b, 7);
      vertex(b, 4);
      vertex(a, 7);
      vertex(b, 4);
      vertex(a, 4);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.scale(0.001, 0.001, 0.001);
    return geo;
  }

  async function equip(group) {
    await ready;
    const alloy = enamel(0.52),
      soft = enamel(0.08);
    finish(soft);
    function fit(root, socket, name) {
      const part = kit[name].clone();
      part.material = name === 'glove' ? soft : alloy;
      (socket ? root.getObjectByName(socket) : root).add(part);
      return part;
    }
    fit(group, null, 'glove');
    const shaft = fit(group, null, 'handle');
    const clamp = fit(shaft, 'socket_head', 'clamp');
    fit(clamp, 'socket_gem', 'hub');
    const trim = ['etch', 'strip', 'core', 'filigree'].map((name, i) =>
      fit(clamp, 'socket_ornament_' + (i + 2), name),
    );
    const head = new T.Mesh(
      blade(),
      new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.48, roughness: 0.33 }),
    );
    finish(head.material);
    const light = new T.Mesh(
      inlay(),
      new T.MeshStandardMaterial({ color: 0x111111, emissive: 0x39dafa, side: T.DoubleSide }),
    );
    light.geometry.computeVertexNormals();
    head.add(light);
    shaft.getObjectByName('socket_head').add(head);
    // Draw the near-field assembly after terrain.
    group.traverse((o) => {
      if (o.isMesh) {
        o.renderOrder = 10;
      }
    });
    group.renderOrder = 10;
    const heat = [0, 0x730500, 0xff5000, 0xffeb44].map((c) => new T.Color(c).convertSRGBToLinear());
    const forge = {
      cut(...args) {
        const g = blade(...args);
        head.geometry.dispose();
        head.geometry = g;
        light.geometry.dispose();
        light.geometry = inlay(...args);
        light.geometry.computeVertexNormals();
      },
      quality(level) {
        light.visible = level >= 3;
        trim.forEach((part, i) => (part.visible = level >= i + 2));
      },
      temperature(t) {
        const f = T.MathUtils.clamp(t, 0, 1) * 3,
          i = Math.min(2, Math.floor(f));
        head.material.emissive.copy(heat[i]).lerp(heat[i + 1], f - i);
      },
    };
    forge.quality(5);
    return forge;
  }

  function rock() {
    const mat = new T.MeshStandardMaterial({ side: T.BackSide, roughness: 0.89 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.shale = { value: shale };
      const varying = 'varying vec3 place, slope, state;\n';
      sh.vertexShader =
        varying +
        'attribute vec3 strata;\n' +
        sh.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n place=position; slope=-normal; state=strata;',
        );
      sh.fragmentShader =
        varying +
        'uniform sampler2D shale;\n' +
        sh.fragmentShader
          .replace(
            '#include <color_fragment>',
            `
          vec3 w=pow(abs(slope),vec3(5.));
          w/=max(.0001,w.x+w.y+w.z);
          vec3 uv=place*.29;
          vec4 a=texture2D(shale,uv.zy), b=texture2D(shale,uv.xz), c=texture2D(shale,uv.xy);
          vec4 tile=a*w.x+b*w.y+c*w.z;
          float winter=1.-smoothstep(12.,42.,length(place.xz)-place.y*2.);
          float drift=tile.a-.5;
          float upward=smoothstep(.28,.84,slope.y+drift*.85);
          float cut=min(1.,state.x);
          float exposed=max(0.,state.x-1.);
          float snow=winter*upward*(1.-cut);
          float frost=(1.-winter)*smoothstep(.49,.8,tile.a)*(.32+upward*.45);
          vec3 slate=mix(vec3(.005,.009,.019),vec3(.072,.105,.15),smoothstep(.2,.82,tile.b));
          slate=mix(slate,vec3(.23,.26,.31)*(.48+tile.b),cut);
          slate*=1.-.77*exposed;
          vec3 powder=vec3(.39,.49,.62)*(.78+drift*.46);
          float shade=smoothstep(.25,.67,texture2D(shale,place.xz*.073+place.yy*.025).b);
          diffuseColor.rgb=mix(slate,powder,snow+frost)*mix(.16,1.04,shade)*min(1.,1.+state.z);
          vec3 dent=vec3(0.,a.g-.5,a.r-.5)*w.x+vec3(b.r-.5,0.,b.g-.5)*w.y+vec3(c.r-.5,c.g-.5,0.)*w.z;`,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `
          normal=normalize(normal+mat3(viewMatrix)*dent*mix(1.75,.24,snow));`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `
          float fracture=smoothstep(.62,.79,tile.b)*exposed;
          totalEmissiveRadiance+=vec3(1.,.115,.012)*fracture*2.6;
          totalEmissiveRadiance+=vec3(1.,.31,.07)*state.y+vec3(.025,.06,.115)*max(0.,state.z);`,
          );
    };
    return mat;
  }

  function landscape(scene, paths, hash) {
    const chunks = new Map(),
      pools = {},
      anchors = [],
      lamps = [];
    const natural = enamel(0.06),
      metal = enamel(0.37);
    // Paths only supply read-only placement guides. No collision or density edits.
    for (const path of paths)
      for (let i = 6; i < path.length - 2; i += 14) {
        const p = path[i],
          next = path[i + 2];
        if (p.big || p.r < 2.2) continue;
        const yaw = Math.atan2(p.x - next.x, p.z - next.z),
          y = p.y - p.r * 0.62;
        anchors.push({ x: p.x, y, z: p.z, yaw });
        for (const side of [-1, 1])
          lamps.push(new T.Vector3(p.x + side * 1.72 * Math.cos(yaw), y + 1.9, p.z - side * 1.72 * Math.sin(yaw)));
      }

    const frustum = new T.Frustum(),
      projection = new T.Matrix4(),
      forward = new T.Vector3(),
      previous = new T.Vector3();
    let changed = false,
      dirty = true,
      last = new T.Vector3(1e4, 0, 0),
      aspect;
    // Only the view changes between stream steps. Expand planes for fast turns and tall props.

    ready.then(() => {
      for (const [name, size] of Object.entries({
        catkin: 360,
        rosette: 190,
        tassel: 100,
        mica: 500,
        briar: 140,
        scree: 200,
        gantry: 28,
      })) {
        const pool = (pools[name] = new T.InstancedMesh(
          kit[name].geometry,
          name === 'gantry' || name === 'mica' ? metal : natural,
          size,
        ));
        pool.instanceColor = new T.InstancedBufferAttribute(new Float32Array(size * 3), 3);
        pool.name = name;
        pool.frustumCulled = false;
        pool.count = 0;
        scene.add(pool);
      }
      dirty = true;
    });
    const up = new T.Vector3(0, 1, 0),
      dummy = new T.Object3D(),
      white = new T.Color();
    function refresh(camera) {
      const p = camera.position;
      if (!pools.gantry) return;
      camera.getWorldDirection(forward);
      if (!dirty && last.distanceToSquared(p) < 0.36 && previous.dot(forward) > 0.998 && aspect === camera.aspect)
        return;
      previous.copy(forward);
      aspect = camera.aspect;
      frustum.setFromProjectionMatrix(
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      last.copy(p);
      dirty = false;
      for (const pool of Object.values(pools)) pool.count = 0;
      function put(name, x, y, z, yaw, scale, n, color = white) {
        const pool = pools[name];
        if (pool.count >= pool.instanceMatrix.count) return;
        dummy.position.set(x, y, z);
        if (dummy.position.distanceToSquared(p) > (name === 'gantry' ? 900 : 324)) return;
        if (frustum.planes.some((plane) => plane.distanceToPoint(dummy.position) < (name === 'gantry' ? -5 : -2.6)))
          return;
        dummy.quaternion.setFromUnitVectors(up, n);
        dummy.rotateY(yaw);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        pool.setColorAt(pool.count, color);
        pool.setMatrixAt(pool.count++, dummy.matrix);
      }
      for (const a of anchors) put('gantry', a.x, a.y, a.z, a.yaw, 1, up);
      for (const chunk of chunks.values()) for (const item of chunk) put(...item);
      for (const pool of Object.values(pools)) {
        pool.instanceMatrix.needsUpdate = true;
        if (pool.instanceColor) pool.instanceColor.needsUpdate = true;
      }
    }
    function decorate(items, attr, k, x, y, z, normal, ore, fresh, h, prox, nearby) {
      const n = normal.negate(),
        depth = Math.sqrt(x * x + z * z) - 2 * y;
      const yaw = hash(x, z) * 6.28;
      const add = (name, size, color) => items.push([name, x, y, z, yaw, size, n, color]);
      let warmth = 0,
        blue = 0;
      for (const l of nearby) {
        const d = (x - l.x) ** 2 + (y - l.y) ** 2 + (z - l.z) ** 2;
        warmth += 0.62 / (1 + d * 2.4);
      }
      if (fresh) {
        if (ore) {
          const size = 0.7 + h * 0.54;
          if (h < 0.76)
            items.push([
              'mica',
              x - n.x * 0.054,
              y - n.y * 0.054,
              z - n.z * 0.054,
              yaw,
              size,
              n,
              tint(ore).multiplyScalar(1.18),
            ]);
        } else {
          const [distance, type] = prox(x, y, z);
          const fraction = T.MathUtils.smoothstep(3.4 - distance, 0, 3.2);
          if (h < fraction * 0.42) add('mica', 0.08 + fraction * 0.15, tint(type).multiplyScalar(1 + fraction));
        }
      } else if (n.y > 0.77) {
        if (h < 0.032) {
          add(depth < 22 ? 'catkin' : 'rosette', 0.65 + hash(y, x) * 0.94);
          blue = 0.24;
        } else if (depth < 21 && x * x + z * z > 85) {
          if (h < 0.06) add('briar', 0.58 + hash(z, x) * 0.9);
          else if (h < 0.105) add('scree', (0.22 + hash(z, x) * 0.54) * (n.y < 0.98 ? 1.6 : 0.6));
        }
      } else if (n.y < -0.78 && h < 0.013) add('tassel', 0.45 + hash(y, z) * 0.71);
      else if (Math.abs(n.y) < 0.42 && h < 0.013) add('rosette', 1.1);
      for (let i = k; i < k + 9; i += 3) {
        attr[i + 1] = warmth;
        attr[i + 2] = blue;
      }
    }
    // Approximate contact shadows on the existing surface, never on the density field.
    function contact(items, pos, attr) {
      for (const [name, x, y, z, , size] of items) {
        if (name === 'tassel') continue;
        const radius = 0.25 + 0.45 * size;
        for (let i = 0; i < pos.length; i += 3) {
          const dx = pos[i] - x;
          if (Math.abs(dx) > radius) continue;
          const d = (dx * dx + (pos[i + 1] - y) ** 2 + (pos[i + 2] - z) ** 2) / (radius * radius);
          if (d < 1) attr[i + 2] = Math.min(attr[i + 2], -0.81 * (1 - d));
        }
      }
    }
    return {
      refresh,
      decorate,
      contact,
      near: (x, z) => lamps.filter((l) => Math.abs(l.x - x) < 9 && Math.abs(l.z - z) < 9),
      commit() {
        if (changed) dirty = true;
        changed = false;
      },
      set(k, items) {
        chunks.set(k, items);
        changed = true;
      },
      drop(k) {
        changed = chunks.delete(k) || changed;
      },
    };
  }
  return { ready, equip, landscape, rock, target, blade, palette, tint };
})();
