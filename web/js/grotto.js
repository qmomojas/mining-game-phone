// Real-time colour studies. All geometry here is decorative, in metres.
// Colours are authored in display space and written in one pass (no tone mapper).
window.Grotto = (() => {
  const T = THREE,
    V = T.Vector3,
    tau = Math.PI * 2;
  const dusk = new URLSearchParams(location.search).get('art') === 'dusk';
  const palette = dusk ? [0, 0xffc76a, 0x72efae, 0xff7864, 0xdb9cff] : [0, 0x23d3bc, 0xaddb5a, 0xff9250, 0xff87c0];
  // Material tier is independent of accumulated hammer quality.
  const tierColors = [0x9eb8cf, 0x35d6c4, 0x96df52, 0xff7836, 0xff74cd];
  const assets = new Map();
  let loaderPromise;
  function townLoader() {
    if (T.GLTFLoader) return Promise.resolve(new T.GLTFLoader());
    if (!loaderPromise) {
      loaderPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'assets/town/GLTFLoader.min.js';
        script.onload = () => resolve(new T.GLTFLoader());
        script.onerror = () => {
          loaderPromise = null;
          reject(new Error('Three.js GLTFLoader'));
        };
        document.head.appendChild(script);
      });
    }
    return loaderPromise;
  }
  function loadTownAsset(key, attach) {
    if (typeof window.fetch !== 'function') return;
    // Share the meshes across players. Each instance owns its transforms and uniforms.
    if (!assets.has(key)) {
      assets.set(
        key,
        townLoader()
          .then((loader) => loader.loadAsync('assets/town/' + key + '.glb'))
          .then((file) => file.scene),
      );
    }
    assets
      .get(key)
      .then((root) => attach(root.clone()))
      .catch((err) => {
        assets.delete(key);
        console.warn('Could not load town asset', key, err);
      });
  }
  const ready = () => Promise.all(assets.values());
  const tint = (i) => new T.Color(palette[i]);
  const fog = new T.Color(dusk ? 0x384878 : 0x688e81);
  const cloth = dusk ? 0x5563a2 : 0xa34325,
    gold = 0xf2c477,
    dark = 0x322937,
    wood = 0x985736;
  const uniforms = { haze: { value: fog }, time: { value: 0 } };
  const aerial = `
   uniform vec3 haze;
   vec3 air(vec3 rgb,float d){
     return mix(rgb,haze,smoothstep(1.,25.,d));
   }`;
  // Keep floor tint in world coordinates, independently of the density field.
  const stalls = { sell: { value: new V(1000, 0, 1000) }, forge: { value: new V(1000, 0, 1000) } };

  // Blender supplies flat-shaded pigments; _tint selects dyed canvas, stones,
  // fire or lamp glass. Use the same flicker as the light with no extra pass.
  function stationMaterial() {
    return new T.ShaderMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      uniforms: { ...uniforms, brush, ores: { value: palette.slice(1).map((hex) => new T.Color(hex)) } },
      vertexShader:
        aerial +
        `
        attribute float _tint;
        uniform float time;
        uniform vec3 ores[4];
        uniform float heat;
        uniform vec3 fireSize;
        varying vec3 dyed,grain;
        void main(){
          vec3 p=position, c=color.rgb;
          float fire=sin(9.*time)+.45*sin(19.*time+1.);
          if(_tint==1.) c*=${dusk ? 'vec3(1.62,.72,1.43)' : 'vec3(.89,.99,.94)'};
          if(_tint==2.)c*=ores[0];
          if(_tint==3.)c*=ores[1];
          if(_tint==4.)c*=ores[2];
          if(_tint==5.)c*=ores[3];
          if(_tint==6.||_tint==7.){
            vec3 hearth=vec3(.998,.95,-.71);
            p=hearth+(p-hearth)*fireSize;
            float t=sin(12.*time+p.x*24.+_tint*1.7);
            p.y+=(p.y-.948)*(.18*t+.09*fire);
            p.x+=.07*t*(p.y-.94);
            c.g+=.09*t;
          }
          if(_tint<6.){
            vec3 d=p-vec3(.998,1.1,-.86);
            float flame=(1.+fire*.075)/(1.+dot(d,d)*3.9);
            c=c*${dusk ? 'vec3(.84,.84,.97)' : 'vec3(.98,.95,.92)'}+
              vec3(.04,.045,.08)+vec3(.73,.26,.036)*flame*heat;
          }
          vec4 eye=modelViewMatrix*vec4(p,1.);
          dyed=air(c,length(eye.xyz));
          grain=vec3(p.x*1.3+p.z*.87,p.y*3.3+p.z*.72,step(_tint,5.));
          gl_Position=projectionMatrix*eye;
        }`,
      fragmentShader: `uniform sampler2D brush;
        varying vec3 dyed,grain;
        void main(){
          float scuff=texture2D(brush,grain.xy).r-.5;
          gl_FragColor=vec4(dyed*(1.+.46*scuff*grain.z),1.);
        }`,
    });
  }

  function enamel(kind) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 144;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = dusk ? '#272342' : kind === 'sell' ? '#183f3b' : '#5b2928';
    ctx.fillRect(0, 0, 512, 144);
    ctx.strokeStyle = '#f4bd64';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (const [x, y] of [
      [9, 27],
      [28, 9],
      [484, 9],
      [503, 27],
      [503, 117],
      [484, 135],
      [28, 135],
      [9, 117],
      [9, 27],
    ])
      ctx.lineTo(x, y);
    ctx.stroke();
    ctx.font = '900 101px "Noto Serif CJK TC","Noto Sans CJK TC",serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff0be';
    for (const [i, char] of [...(kind === 'sell' ? '收購站' : '鍛造坊')].entries())
      ctx.fillText(char, 141 + i * 115, 74);
    for (const x of [48, 464]) {
      ctx.beginPath();
      ctx.moveTo(x, 44);
      ctx.lineTo(x + 15, 72);
      ctx.lineTo(x, 100);
      ctx.lineTo(x - 15, 72);
      ctx.fill();
    }
    const mesh = new T.Mesh(
      new T.PlaneGeometry(1.362, 0.384),
      new T.MeshBasicMaterial({ map: new T.CanvasTexture(canvas) }),
    );
    mesh.rotation.y = Math.PI;
    mesh.position.set(
      kind === 'sell' ? 0 : -0.52,
      kind === 'sell' ? 2.116 : 2.124,
      kind === 'sell' ? -0.68 : -0.696,
    );
    return mesh;
  }

  function station(kind) {
    const group = new T.Group();
    group.name = kind;
    // The mesh was authored facing -Z. Expose a +Z front in local space,
    // including the sign, light and flame. The host adds a translated anchor
    // with no rotation, so face that anchor's entrance when mounted in-game.
    const front = new T.Group();
    front.rotation.y = Math.PI;
    group.add(front);
    front.add(enamel(kind));
    group.addEventListener('added', () => {
      const anchor = group.parent;
      group.getWorldPosition(stalls[kind].value);
      const entrance = window.__game?.P?.pos;
      if (entrance && anchor.isGroup && !anchor.rotation.y && !group.rotation.y) {
        const at = stalls[kind].value;
        group.rotation.y = Math.atan2(entrance.x - at.x, entrance.z - at.z);
      }
    });
    const material = stationMaterial();
    material.uniforms.heat = { value: kind === 'forge' ? 1 : 0 };
    material.uniforms.fireSize = { value: new V(1, 1, 1) };
    loadTownAsset(kind, (root) => {
      root.traverse((child) => {
        if (child.isMesh) child.material = material;
      });
      front.add(root);
    });
    if (kind === 'forge') {
      const halo = new T.Sprite(
        new T.SpriteMaterial({
          color: 0xff751a,
          map: hearthHalo(),
          blending: T.AdditiveBlending,
          depthWrite: false,
        }),
      );
      // The game looks these names up synchronously. The same scale vector
      // animates the batched flame vertices once their GLB arrives.
      const fire = new T.Group(),
        light = new T.PointLight(0xff8a3d, 1.4, 7);
      fire.name = 'fire';
      light.name = 'fireLight';
      fire.position.set(0.998, 1.18, -0.833);
      light.position.set(0.998, 1.25, -0.92);
      material.uniforms.fireSize.value = fire.scale;
      halo.scale.setScalar(1.87);
      halo.onBeforeRender = () => {
        halo.material.opacity = 0.58 + 0.046 * Math.sin(uniforms.time.value * 11);
      };
      fire.add(halo);
      front.add(fire, light);
    }
    return group;
  }

  function hearthHalo() {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const ctx = c.getContext('2d'),
      f = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
    f.addColorStop(0, 'white');
    f.addColorStop(0.45, 'rgba(255,213,117,.45)');
    f.addColorStop(1, 'rgba(255,180,64,0)');
    ctx.fillStyle = f;
    ctx.fillRect(0, 0, 96, 96);
    return new T.CanvasTexture(c);
  }

  function miner(name, tier) {
    const group = new T.Group(),
      arm = new T.Group();
    group.add(arm);
    let hash = 0;
    for (const c of name || '') hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
    const coats = dusk ? [0x9fa8ff, 0x69cedc, 0xdb93b1] : [0xef8b49, 0x51c9bf, 0xbb9ad5];
    const material = new T.ShaderMaterial({
      side: T.DoubleSide,
      vertexColors: true,
      uniforms: {
        ...uniforms,
        brush,
        coat: { value: new T.Color(coats[hash % coats.length]) },
        metal: { value: new T.Color() },
      },
      vertexShader:
        aerial +
        `
        attribute float _tint;
        uniform vec3 coat,metal;
        varying vec3 dyed;
        varying vec2 uvBrush;
        void main(){
          vec4 eye=modelViewMatrix*vec4(position,1.);
          vec3 c=color.rgb;
          if(_tint==1.)c*=coat;
          if(_tint==2.)c*=metal*1.22;
          float key=smoothstep(-.45,.46,dot(normalMatrix*normal,vec3(-.4,.78,.41)));
          vec3 tone=c*(.73+.34*key)+vec3(.052,.057,.083)*(1.-key);
          dyed=air(max(max(c.r,c.g),c.b)>.97?c:tone,length(eye.xyz));
          uvBrush=vec2(position.x+position.z,position.y)*2.6;
          gl_Position=projectionMatrix*eye;
        }`,
      fragmentShader: `uniform sampler2D brush;varying vec3 dyed;varying vec2 uvBrush;
        void main(){gl_FragColor=vec4(dyed*(.87+.26*texture2D(brush,uvBrush).r),1.);}`,
    });
    function setTier(n) {
      material.uniforms.metal.value.setHex(tierColors[n] ?? tierColors[0]);
    }
    setTier(tier);
    loadTownAsset('miner', (root) => {
      const torso = root.getObjectByName('worker'),
        swing = root.getObjectByName('swing');
      torso.material = swing.material = material;
      arm.position.copy(swing.position);
      swing.position.set(0, 0, 0);
      arm.add(swing);
      group.add(torso);
    });
    // The host removes a visitor on timeout or disconnect. Only the shader
    // is private to this player. Keep the shared GLB geometry cached.
    group.addEventListener('removed', () => material.dispose());
    return { group, arm, setTier };
  }

  // A seamless wash with overlapping dry-brush marks, painted once at startup.
  function wash() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#818181';
    ctx.fillRect(0, 0, 512, 512);
    let seed = 321;
    function rand() {
      seed = (Math.imul(1664525, seed) + 1013904223) | 0;
      return (seed >>> 0) / 4294967296;
    }
    for (const [count, length, width, alpha] of [
      [180, 136, 54, 0.23],
      [600, 55, 19, 0.14],
      [2200, 28, 4, 0.095],
      [4200, 7, 2, 0.085],
    ]) {
      for (let i = 0; i < count; i++) {
        const x = rand() * 512,
          y = rand() * 512,
          w = length * (0.3 + rand()),
          h = width * (0.25 + rand()),
          s = (rand() - 0.68) * w * 0.54;
        ctx.fillStyle = rand() < 0.48 ? '#151515' : '#fefefe';
        ctx.globalAlpha = alpha;
        for (const a of [x, x - 512])
          for (const b of [y, y - 512, y + 512]) {
            ctx.beginPath();
            ctx.moveTo(a, b);
            ctx.lineTo(a + w * 0.38, b + s * 0.24 - h * 0.54);
            ctx.lineTo(a + w, b + s);
            ctx.lineTo(a + w * 0.7, b + s * 0.8 + h * 0.31);
            ctx.lineTo(a + w * 0.22, b + s * 0.3 + h * 0.45);
            ctx.fill();
          }
      }
    }
    // Interrupted bands of sediment. Line widths and offsets vary with the bed.
    for (let i = 0; i < 40; i++) {
      const x = rand() * 512,
        y = rand() * 512,
        w = 65 + rand() * 239;
      const path = [
        [0, 0],
        [0.13, -0.045],
        [0.27, -0.052],
        [0.39, -0.105],
        [0.72, -0.135],
        [0.86, -0.19],
        [1, -0.2],
      ];
      for (const pt of path) pt[1] += (rand() - 0.5) * 0.049;
      for (const a of [x, x - 512])
        for (const b of [y, y - 512, y + 512]) {
          for (const offset of [12, 4, -3]) {
            ctx.globalAlpha = offset === 12 ? 0.14 : offset > 0 ? 0.33 : 0.22;
            ctx.fillStyle = offset < 0 ? '#e7dfb8' : '#171419';
            ctx.beginPath();
            for (const [u, v] of path) ctx.lineTo(a + u * w, b + v * w);
            for (let j = path.length - 2; j > 0; j--) {
              const [u, v] = path[j];
              ctx.lineTo(a + u * w - offset * 0.3, b + v * w + offset * (1 - Math.abs(u - 0.5)));
            }
            ctx.fill();
          }
        }
    }
    // Paired ink and chalk strokes along broken bedding planes.
    for (let i = 0; i < 100; i++) {
      const x = rand() * 512,
        y = rand() * 512,
        w = 18 + rand() * 112;
      const end = w * (rand() - 0.73) * 0.4;
      for (const a of [x, x - 512])
        for (const b of [y, y - 512, y + 512]) {
          for (const light of [false, true]) {
            ctx.globalAlpha = light ? 0.11 : 0.28;
            ctx.fillStyle = light ? '#f5eee4' : '#181716';
            ctx.beginPath();
            ctx.moveTo(a, b);
            ctx.lineTo(a + w * 0.34, b + end * 0.38 - 2);
            ctx.lineTo(a + w, b + end);
            ctx.lineTo(a + w * 0.27, b + end * 0.38 + (light ? -5 : 1));
            ctx.fill();
          }
        }
    }
    const map = new T.CanvasTexture(c);
    map.wrapS = map.wrapT = T.RepeatWrapping;
    return map;
  }
  const brush = { value: wash() };
  function rock() {
    return new T.ShaderMaterial({
      uniforms: { ...uniforms, ...stalls, brush },
      side: T.BackSide,
      vertexShader:
        aerial +
        `
      uniform vec3 sell,forge;
      uniform float time;
      attribute vec3 strata;
      varying vec3 pigment,uvRock,weight;
      varying float contrast;
      void main(){
        vec3 p=position,n=-normal;
        vec4 eye=modelViewMatrix*vec4(p,1.);
        float d=length(eye.xyz);
        vec3 w=n*n;
        weight=w*w/max(.01,dot(w,w));
        uvRock=p*vec3(.17,.21,.17);
        float rise=smoothstep(.24,.92,n.y);
        float band=sin(p.y*3.6+p.x*.74+sin(p.z*1.7)+sin(p.x*1.25+p.z*.55));
        float pool=sin(p.x*.75+p.z*.52)+cos(p.z*.94-p.x*.29+p.y*.75);
        float sun=smoothstep(-.22,.96,dot(n,vec3(-.47,.72,.48))+.23*pool);
        float sky=1.-smoothstep(2.,9.,p.y);
        float light=.22+.44*sun+.21*sky+.08*band+.14*pool;
        float reach=1.-smoothstep(1.,6.,d);
        vec3 cool=${dusk ? 'vec3(.068,.077,.166)' : 'vec3(.068,.128,.145)'};
        vec3 warm=${dusk ? 'vec3(.26,.31,.45)' : 'vec3(.39,.48,.372)'};
        vec3 stone=mix(cool,warm,clamp(light*.91,0.,1.));
        float humidity=smoothstep(-.5,1.,pool+.2*band);
        vec3 moss=${dusk ? 'vec3(.215,.22,.405)' : 'vec3(.255,.405,.18)'};
        vec3 sand=${dusk ? 'vec3(.33,.407,.61)' : 'vec3(.72,.60,.43)'};
        float ground=smoothstep(.74,.995,n.y);
        stone=mix(stone,moss*(.72+sun*.47),humidity*rise*.87);
        stone=mix(stone,sand*(.66+.34*sun),ground*(1.-humidity*.86)*.93);
        float cut=min(1.,strata.x);
        stone=mix(stone,mix(cool,warm,.53+.18*band),cut);
        stone=mix(stone,cool*.48,max(0.,strata.x-1.));
        float foot=(1.-smoothstep(.08,2.2,abs(p.y)))*(1.-ground);
        stone*=(1.-.71*strata.z)*(1.-foot*.39);
        stone=mix(stone,cool,.68*(1.-sky));
        stone+=vec3(.10,.093,.058)*reach + vec3(1.,.49,.12)*strata.y;
        float shaft=smoothstep(.66,1.98,pool)*sky*(1.-cut);
        stone+=${dusk ? 'vec3(.054,.225,.34)' : 'vec3(.39,.35,.188)'}*shaft;
        float ds=distance(p,sell),df=distance(p,forge);
        stone*=.56+.44*smoothstep(.85,2.25,min(ds,df));
        stone+=vec3(1.,.39,.044)*(.39+.025*sin(time*9.))*(1.-smoothstep(.55,2.9,df));
        pigment=air(stone,d);
        contrast=(1.-smoothstep(5.,22.,d))*(.72+rise*.17);
        gl_Position=projectionMatrix*eye;
      }`,
      fragmentShader: `
      uniform sampler2D brush;
      varying vec3 pigment,uvRock,weight;
      varying float contrast;
      void main(){
        vec3 p=uvRock;
        float paint=dot(weight,vec3(texture2D(brush,p.zy).r,texture2D(brush,p.xz).r,texture2D(brush,p.xy).r));
        float fibre=texture2D(brush,vec2(p.x+p.z,p.y+.36*p.z)*3.7).r;
        float value=paint-.51+.34*(fibre-.5)+.048*smoothstep(.63,.71,paint);
        gl_FragColor=vec4(pigment*(1.+contrast*value*1.38),1.);
      }`,
    });
  }
  // Per-vertex stepped diffuse light. Bright petals and crystal facets carry their own colour.
  function paint(crystal = null) {
    const hand = crystal !== null;
    return new T.ShaderMaterial({
      uniforms: { ...uniforms, brush, ...(hand ? { crystal } : {}) },
      side: T.DoubleSide,
      vertexColors: true,
      vertexShader:
        aerial +
        `
     uniform vec3 crystal;
     varying vec3 dye;
     varying vec2 grain;
     void main(){
       vec3 p=position,n=normal;
       #ifdef USE_INSTANCING
       p=(instanceMatrix*vec4(p,1.)).xyz;
       n=mat3(instanceMatrix)*n;
       #endif
       vec4 eye=modelViewMatrix*vec4(p,1.);
       n=normalize(${hand ? 'normalMatrix*n' : 'n'});
       float f=dot(n,vec3(-.4,.74,.54));
       float key=.64+.18*smoothstep(-.38,-.12,f)+.26*smoothstep(.29,.58,f);
       vec3 tone=color.rgb*key+vec3(.024,.037,.072)*(1.-key);
       #ifdef USE_INSTANCING
         // Palette is darkest at the plant root. Motifs share the rock lighting field.
         float sunlight=sin(p.x*.75+p.z*.52)+cos(p.z*.94-p.x*.29+p.y*.75);
         float tint=.5+.5*sin(dot(instanceMatrix[3].xz,vec2(1.3,3.9)));
         float lift=smoothstep(-.09,.42,position.y);
         tone*=mix(vec3(.52,.56,.68),vec3(1.05,.99,.89),lift)*(.88+.14*sunlight+.12*tint);
         tone+=vec3(.035,.052,.065)*lift;
       #endif
       if(max(max(color.r,color.g),color.b)>.96)tone=color.rgb;
       // White paint on grip modules marks the enamel and gem facets.
       ${hand ? 'if(min(min(color.r,color.g),color.b)>.99) tone=crystal*(.8+.5*key);' : ''}
       dye=air(tone,length(eye.xyz));
       grain=vec2(position.x+.32*position.z,position.y+.51*position.z);
       gl_Position=projectionMatrix*eye;
     }`,
      fragmentShader: `varying vec3 dye; varying vec2 grain; uniform sampler2D brush;
      void main(){gl_FragColor=vec4(dye${hand ? '*(.82+.35*texture2D(brush,grain*5.).r)' : '*(.83+.34*texture2D(brush,grain*.77).r)'},1.);}`,
    });
  }
  // One vertex-coloured mesh per replaceable part or instanced motif.
  function shapes() {
    const vertices = [],
      rgb = [];
    function tri(a, b, c, col) {
      const ink = new T.Color(col);
      for (const p of [a, b, c]) {
        vertices.push(...p);
        rgb.push(ink.r, ink.g, ink.b);
      }
    }
    function rod(start, end, r, s, col, sides = 6, flat = 1) {
      const a = new V(...start),
        b = new V(...end),
        d = b.clone().sub(a).normalize();
      const u = d
        .clone()
        .cross(Math.abs(d.z) > 0.98 ? new V(0, 1, 0) : new V(0, 0, 1))
        .normalize();
      const v = d.clone().cross(u).multiplyScalar(flat);
      const ring = (origin, size) =>
        Array.from({ length: sides }, (_, i) =>
          origin
            .clone()
            .addScaledVector(u, size * Math.cos((i * tau) / sides))
            .addScaledVector(v, size * Math.sin((i * tau) / sides))
            .toArray(),
        );
      const A = ring(a, r),
        B = ring(b, s);
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        tri(A[i], A[j], B[i], col);
        if (s) tri(B[i], A[j], B[j], col);
        if (i > 0 && j) {
          tri(A[0], A[j], A[i], col);
          if (s) tri(B[0], B[i], B[j], col);
        }
      }
    }
    function geometry() {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
      g.computeVertexNormals();
      return g;
    }
    return { rod, tri, geometry };
  }
  const target = dusk
    ? [
        [-256, -115, -112],
        [-210, -65, -33],
        [-146, -30, 12],
        [-76, -20, 35],
        [0, -34, 42],
        [60, -19, 29],
        [108, -29, 19],
        [129, -51, 28],
        [163, -67, 43],
        [172, -54, 46],
      ]
    : [
        [-269, -155, -152],
        [-230, -99, -72],
        [-170, -49, -7],
        [-100, -27, 26],
        [-53, -24, 33],
        [0, -32, 32],
        [58, -21, 30],
        [127, -48, 3],
        [174, -94, -70],
        [182, -104, -100],
      ];
  // Project the player's two cut arcs onto the equipped head. Keep both tips
  // and the socket fixed. Older saves can have a notch but no arc samples.
  function finishedSections(trace, notch) {
    if (!trace && !notch) return target;
    const sections = [];
    const sample = (arc, t) => {
      if (!arc) return 0;
      const i = t * (arc.length - 1);
      return T.MathUtils.clamp(T.MathUtils.lerp(arc[Math.floor(i)], arc[Math.ceil(i)], i % 1), -0.068, 0.054);
    };
    for (let i = 0; i < target.length - 1; i++) {
      const start = target[i],
        end = target[i + 1];
      for (let j = 0; j < 4; j++) {
        const [x, y, top] = start.map((value, k) => T.MathUtils.lerp(value, end[k], j / 4));
        const t = (i + j / 4) / (target.length - 1);
        const taper = Math.min(1, Math.abs(x) / 52, t * 10, (1 - t) * 10);
        const scale = taper * Math.min(225, (top - y) * 5);
        const chip = !trace && notch ? 12 * Math.max(0, 1 - Math.abs(x + 155) / 32) : 0;
        const back = top + scale * sample(trace?.back, t);
        const edge = y - scale * sample(trace?.edge, t) + chip;
        sections.push([x, Math.min(edge, back - 3), back]);
      }
    }
    sections.push(target[target.length - 1]);
    return sections;
  }
  function blade(sections = target, thickness = 24, angle = 32) {
    const p = [],
      colors = [],
      h = thickness / 2;
    for (const [x, y, top] of sections) {
      const run = angle ? Math.min((top - y) * 0.68, (h - 1) / Math.tan((angle * Math.PI) / 180)) : 0;
      const lip = angle ? 1 : h;
      p.push([
        [x, y, -lip, 0],
        [x, y + run, -h, run / (top - y || 1)],
        [x, top, -h, 1],
        [x, top, h, 1],
        [x, y + run, h, run / (top - y || 1)],
        [x, y, lip, 0],
      ]);
    }
    const pos = [],
      uv = [];
    function tri(a, b, c, hex) {
      const col = new T.Color(hex);
      for (const v of [a, b, c]) {
        pos.push(v[0], v[1], v[2]);
        uv.push(v[0] * 0.001, v[3]);
        colors.push(col.r, col.g, col.b);
      }
    }
    for (let i = 1; i < p.length; i++)
      for (let j = 0; j < 6; j++) {
        const a = p[i - 1],
          b = p[i],
          k = (j + 1) % 6,
          color = angle && (j === 0 || j >= 4) ? 0xd7eff1 : dusk ? 0x52658c : 0x435d6f;
        tri(a[j], a[k], b[k], color);
        tri(a[j], b[k], b[j], color);
      }
    for (const cap of [p[0].slice().reverse(), p[p.length - 1]])
      for (let i = 1; i < 5; i++) tri(cap[0], cap[i], cap[i + 1], 0x788799);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geo.scale(0.001, 0.001, 0.001);
    geo.computeVertexNormals();
    return geo;
  }

  // Both the blade inlay and the forge mark are emissive, vertex-coloured
  // enamel. Build them as one mesh, in the same millimetre space as blade().
  const sigils = {
    echo: [0x0e485b, 0x36f4e0, 0xb6fffc],
    rift: [0x862307, 0xff8d19, 0xffef8c],
    star: [0x522e8a, 0xc884ff, 0xffdeff],
  };
  function stamp({ tri, rod }, { sigil, attrs = {} }) {
    const [shadow, hue, light] = sigils[sigil];
    // A raised ridge has a lit face, a shaded return and two tapered points.
    // Keep the ornament within the crown so it never becomes the VR tip.
    function point(x, y, z, dx, dy, width) {
      const scale = width / Math.hypot(dx, dy);
      const mid = [x + dx * 0.32, y + dy * 0.32, z + 3];
      const l = [mid[0] - scale * dy, mid[1] + scale * dx, z];
      const r = [mid[0] + scale * dy, mid[1] - scale * dx, z];
      const a = [x, y, z], b = [x + dx, y + dy, z];
      tri(a, l, mid, hue);
      tri(a, mid, r, shadow);
      tri(l, mid, b, light);
      tri(r, mid, b, hue);
    }
    if (sigil === 'echo') {
      for (const [radius, z] of [[24, 54], [39, 40]]) {
        const at = (i, r) => [r * Math.cos(i * tau / 28), r * Math.sin(i * tau / 28), z];
        for (let i = 0; i < 28; i++) {
          if (i % 14 === 0 || i % 14 === 13) continue;
          const a = at(i, radius - 2), b = at(i, radius + 2);
          const c = at(i + 1, radius - 2), d = at(i + 1, radius + 2);
          tri(a, b, c, hue);
          tri(b, d, c, i % 7 < 3 ? light : hue);
          const inner = at(i, radius - 5);
          tri(a, c, inner, shadow);
          tri(c, at(i + 1, radius - 5), inner, shadow);
        }
      }
      for (const side of [-1, 1]) {
        point(side * 17, 0, 55, side * 23, 0, 5);
        point(side * 41, 0, 32, side * 47, 4, 9);
      }
    } else if (sigil === 'rift') {
      for (const side of [-1, 1]) {
        // Interlocked saw teeth, cut away from the socket on both sides.
        for (let i = 0; i < 3; i++) {
          const x = side * (20 + i * 19), y = 19 - i * 4;
          const z = i === 0 ? 52 : 35;
          point(x, -y, z, side * 21, y * 2 + 6, 8 - i);
          point(x + side * 20, y + 6, z, -side * 2, -y, 5);
        }
        point(side * 68, 1, 31, side * 29, 3, 5);
      }
    } else {
      for (let i = 0; i < 8; i++) {
        const x = Math.cos(i * tau / 8), y = Math.sin(i * tau / 8);
        const reach = i % 2 ? 25 : i % 4 ? 33 : 57;
        point(x * 14, y * 12, 51, x * reach, y * reach, i % 2 ? 5 : 8);
      }
      for (const side of [-1, 1]) point(side * 74, 4, 32, side * 14, 0, 4);
    }

    // Reading down the grip: strength, sharpness, luck, width. Each successive
    // hammer roll thickens its band without touching the head or the grip point.
    for (const [i, key] of ['power', 'sharp', 'luck', 'wide'].entries()) {
      const level = Math.min(8, attrs[key] | 0);
      if (level <= 0) continue;
      const y = -128 - i * 18, w = 4 + level;
      const color = [0xff7948, 0xabedff, 0xb5ef62, 0xe7a2ff][i];
      rod([0, y - w - 2, 0], [0, y + 2, 0], 23, 23, dark, 10);
      rod([0, y - w, 0], [0, y, 0], 24, 24, color, 10);
      point(0, y + 3, 25, 0, -w - 6, 5);
    }
  }

  function inlay(pick, pigment, sections = target, thickness = 24) {
    const kit = shapes();
    if (pick.q >= 2) {
      for (let i = 1; i < sections.length; i++) {
        const [a, b] = [sections[i - 1], sections[i]];
        if (Math.min(Math.abs(a[0]), Math.abs(b[0])) < 90 || Math.min(a[2] - a[1], b[2] - b[1]) < 12) continue;
        const vertex = ([x, , y], inset) => [x, y - inset, thickness / 2 + 0.3];
        kit.tri(vertex(a, 7), vertex(b, 7), vertex(b, 4), pigment);
        kit.tri(vertex(a, 7), vertex(b, 4), vertex(a, 4), pigment);
      }
    }
    if (Object.hasOwn(sigils, pick.sigil)) stamp(kit, pick);
    return kit.geometry().scale(0.001, 0.001, 0.001);
  }

  // The grip and sockets use metre-local coordinates throughout. Keep the first
  // point of the cut at -X; game.js turns -X into the VR forward direction (-Z).
  function forgedSteel() {
    return new T.ShaderMaterial({
      uniforms: {
        ...uniforms,
        brush,
        heat: { value: new T.Color(0) },
        crystal: { value: new T.Color() },
        tier: { value: 0 },
        detail: { value: 0 },
        craft: { value: new T.Vector2() },
      },
      side: T.DoubleSide,
      vertexColors: true,
      vertexShader: `
        varying vec2 bladeUV;
        varying vec3 face;
        void main(){
          bladeUV=uv;
          vec3 n=normalize(normalMatrix*normal);
          face=vec3(dot(n,vec3(-.36,.57,.74)),n.x,step(.75,color.r));
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        varying vec2 bladeUV;
        varying vec3 face;
        uniform sampler2D brush;
        uniform vec3 crystal, heat;
        uniform float tier, detail;
        uniform vec2 craft;
        void main(){
          float x=bladeUV.x, h=bladeUV.y;
          float rough=texture2D(brush,vec2(x*2.8,h*.16)).r-.5;
          float gloss=smoothstep(.48,.98,cos(x*42.-h*.9+face.y*1.6));
          float polish=.75+.23*face.x+.23*gloss+.27*rough;
          float saw=abs(fract(x*17.-.2*h)*2.-1.);
          vec3 body=vec3(.29,.375,.47);
          vec3 lip=vec3(.82,.91,.96);
          float veins=0.;
          if(tier>.5 && tier<1.5){
            // Warm copper lamination under a blue-green oxide.
            body=mix(vec3(.55,.225,.12),crystal*.82,smoothstep(.22,.52,h+.24*rough));
            lip=vec3(1.,.75,.54);
            veins=.6*smoothstep(.87,.99,cos(h*27.+x*80.+rough*2.));
          } else if(tier>=1.5 && tier<2.5){
            // Bands of cleaved green crystal and warm gold near the cutting edge.
            body=mix(vec3(.05,.28,.21),crystal,.19+.5*saw);
            lip=vec3(.83,.99,.55);
            veins=smoothstep(.78,.99,1.-abs(saw-.94*h));
          } else if(tier>=2.5 && tier<3.5){
            // Irregular incandescent seams under cooled scale.
            body=mix(vec3(.28,.095,.17),vec3(.93,.28,.05),1.-h);
            lip=vec3(1.,.68,.23);
            veins=1.-smoothstep(.02,.19,abs(saw*.55+.19+rough*.38-h));
          } else if(tier>=3.5){
            // Opal flashes follow the facets when the wrist turns.
            float band=x*36.+h*2.+face.y;
            body=vec3(.57,.46,.79)+.32*cos(band+vec3(0.,2.,4.));
            lip=mix(vec3(.65,1.,1.),vec3(1.,.72,.95),.5+.5*cos(band));
            veins=.8*smoothstep(.93,.99,cos(band*3.+rough));
          }
          vec3 steel=mix(body,lip,face.z)*polish;
          steel+=gloss*vec3(.17,.18,.19);
          // Poor cuts retain scale on the cheek; grinding controls the
          // brightness of the polish line along the actual lip.
          float wear=(1.-face.z)*craft.x;
          steel+=vec3(.21,.15,.10)*wear*(.53+rough);
          steel+=vec3(.34,.45,.5)*face.z*craft.y*(1.-smoothstep(.01,.23,h));
          steel+=crystal*(.14*detail+.83*veins*(1.-face.z));
          steel=mix(steel,heat*(1.18-h*.46)*(.78+.26*polish),smoothstep(.0,.42,heat.r));
          gl_FragColor=vec4(steel,1.);
        }`,
    });
  }

  // The three interchangeable components and ornament set are authored in Blender.
  // Render matching procedural geometry immediately so the VR grip and tip are
  // always measured synchronously, even on a slow connection. Keep existing
  // sockets/visibility when replacing a component; use the cached mesh only once.
  function fitModules(haft, clamp, bezel, trims) {
    function fit(kind, parts) {
      loadTownAsset('pick/' + kind + (dusk ? '-dusk' : '-moss'), (scene) => {
        for (const part of parts) {
          const source = scene.getObjectByName(part.name);
          if (!source?.isMesh) continue;
          part.geometry.dispose();
          // The download holds welded vertices. Expand only these small
          // modules to restore faceted normals without sending them over HTTP.
          part.geometry = source.geometry.toNonIndexed();
          part.geometry.computeVertexNormals();
        }
      });
    }
    fit('ash', [haft]);
    fit('binding', [clamp]);
    fit('bezel', [bezel]);
    let requested = false;
    return () => {
      if (requested) return;
      requested = true;
      fit('ornaments', trims);
    };
  }

  const equipped = new WeakMap();
  let activeTool;
  function setPick(group, pick = {}) {
    activeTool = equipped.get(group) || equip(group);
    activeTool.update(pick, finishedSections(pick.trace, pick.notch));
  }
  function finishPick(trace) {
    const pick = window.__game?.me?.pick;
    // Use the quantized ledger samples immediately after quenching, too.
    // Otherwise the edge subtly changes when switching devices or reloading.
    activeTool?.finish(pick?.trace || trace, pick?.notch);
  }
  function equip(group) {
    let tier = 0,
      q = 0;
    const steel = forgedSteel(),
      finish = paint(steel.uniforms.crystal);
    const alloy = dusk ? 0xf0bd71 : 0xd99851,
      dye = dusk ? 0x274769 : 0x743523;
    const hide = dusk ? 0x4c3540 : 0x753d29,
      suede = dusk ? 0x765355 : 0x995535;
    const braid = dusk ? 0x7fbfc1 : 0xe8b379;
    function part(parent, name, draw) {
      const kit = shapes(),
        { rod, tri } = kit;
      function sleeve(rows, sides = 10) {
        let last;
        for (let k = 0; k < rows.length; k++) {
          const [p, r, col, flat = 1] = rows[k],
            a = new V(...p);
          const d = new V(...rows[Math.min(rows.length - 1, k + 1)][0])
            .sub(new V(...rows[Math.max(0, k - 1)][0]))
            .normalize();
          const u = d
              .clone()
              .cross(new V(0, 1, 0))
              .normalize(),
            v = d.clone().cross(u);
          const ring = Array.from({ length: sides }, (_, i) =>
            a
              .clone()
              .addScaledVector(u, r * Math.cos((i * tau) / sides))
              .addScaledVector(v, r * flat * Math.sin((i * tau) / sides))
              .toArray(),
          );
          for (let i = 0; i < sides; i++) {
            const j = (i + 1) % sides;
            if (last) {
              tri(last[i], last[j], ring[i], col);
              tri(ring[i], last[j], ring[j], col);
            }
            if (k === 0) tri(p, ring[j], ring[i], col);
            if (k === rows.length - 1) tri(p, ring[i], ring[j], col);
          }
          last = ring;
        }
      }
      draw(rod, tri, sleeve);
      const mesh = new T.Mesh(kit.geometry(), finish);
      mesh.name = name;
      parent.add(mesh);
      return mesh;
    }
    function socket(parent, name, x = 0, y = 0, z = 0) {
      const o = new T.Group();
      o.name = name;
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    }
    const haft = part(group, 'ash', (rod, tri) => {
      rod([0, -0.235, 0], [0, 0.343, 0], 0.023, 0.018, dusk ? 0x70413a : 0xaf6035, 12);
      for (const [y, len, r, c] of [
        [-0.23, 0.025, 0.026, dark],
        [0.07, 0.022, 0.025, dark],
        [0.087, 0.006, 0.026, alloy],
        [0.183, 0.005, 0.022, gold],
        [0.188, 0.045, 0.022, dye],
        [0.233, 0.008, 0.024, alloy],
        [0.33, 0.016, 0.026, alloy],
      ])
        rod([0, y, 0], [0, y + len, 0], r, r, c, 10);
      for (let i = 0; i < 11; i++) {
        const t = i * 0.49,
          z = 0.0208 * Math.cos(t),
          x = 0.0208 * Math.sin(t);
        tri(
          [x, 0.093, z],
          [x + 0.0016, 0.093, z],
          [x + 0.0004, 0.16 + Math.sin(i) * 0.018, z],
          i % 3 ? 0x663527 : 0xdd9260,
        );
      }
      // Crossed sash binding near the ferrule.
      for (let i = 0; i < 3; i++) {
        const y = 0.19 + i * 0.013;
        rod([-0.017, y, 0.017], [0.017, y + 0.012, 0.017], 0.0024, 0.0024, braid, 4);
        rod([-0.017, y + 0.012, 0.017], [0.017, y, 0.017], 0.0024, 0.0024, braid, 4);
      }
    });
    const top = socket(haft, 'socket_head', 0, 0.3, 0);
    const head = new T.Mesh(blade(), steel);
    head.name = 'forged-steel';
    top.add(head);
    const clamp = part(top, 'binding', (rod, tri) => {
      rod([0, -0.061, 0], [0, 0.039, 0], 0.029, 0.035, dark, 10);
      for (let i = 0; i < 4; i++) {
        const y = -0.058 + i * 0.014;
        rod([0, y, 0], [0, y + 0.012, 0], 0.033, 0.032, i % 2 ? dye : hide, 10);
      }
      for (const s of [-1, 1]) {
        rod([0, 0, 0.016], [s * 0.087, 0.005, 0.016], 0.027, 0.009, dye, 6, 0.34);
        rod([0, 0.02, 0.024], [s * 0.08, 0.012, 0.024], 0.003, 0.002, alloy, 4);
        rod([0, -0.019, 0.024], [s * 0.08, -0.003, 0.024], 0.003, 0.002, alloy, 4);
        for (const x of [0.046, 0.074]) rod([s * x, 0.002, 0.023], [s * x, 0.002, 0.028], 0.005, 0.004, gold, 6);
      }
    });
    const seat = socket(clamp, 'socket_gem', 0, 0, 0.032);
    const facets = dusk ? 4 : 8;
    const bezel = part(seat, 'bezel', (rod) => {
      rod([0, 0, 0], [0, 0, 0.006], 0.041, 0.038, dark, facets);
      rod([0, 0, 0.006], [0, 0, 0.011], 0.036, 0.032, alloy, facets);
      rod([0, 0, 0.011], [0, 0, 0.015], 0.029, 0.027, dark, facets);
      rod([0, 0, 0.015], [0, 0, 0.016], 0.019, 0.012, 0xffffff, facets);
      rod([0, 0, 0.016], [0, 0, 0.018], 0.011, 0.009, alloy, 6);
    });
    const trim = (q, parent, draw) => part(socket(parent, 'socket_ornament_' + q), 'tier' + q, draw);
    const tiers = [
      trim(2, clamp, (rod, tri) => {
        for (const s of [-1, 1])
          for (let i = 0; i < 3; i++) {
            const x = s * (0.053 + 0.006 * i);
            tri([x, -0.006, 0.028], [x + s * 0.005, 0.005, 0.028], [x, 0.009, 0.028], gold);
          }
      }),
      trim(3, clamp, (rod) => rod([0, -0.063, 0], [0, -0.058, 0], 0.029, 0.029, 0xffffff, 9)),
      trim(4, bezel, (rod) => {
        rod([0, 0, 0.015], [0, 0, 0.022], 0.022, 0.015, 0xffffff, facets);
        rod([0, 0, 0.022], [0, 0, 0.025], 0.014, 0.01, 0xffffff, facets);
        rod([-0.003, 0.003, 0.025], [-0.003, 0.003, 0.027], 0.006, 0.004, 0xfff8c5, 4);
      }),
      trim(5, clamp, (rod, tri) => {
        for (const s of [-1, 1]) {
          const x = s * 0.041;
          rod([x, 0.012, 0.031], [x, -0.044, 0.034], 0.002, 0.002, braid, 4);
          rod([x, -0.044, 0.034], [x, -0.059, 0.034], 0.008, 0.005, alloy, 7);
          const end = [x + s * 0.027, s < 0 ? -0.114 : -0.128, 0.031];
          const base = [x, -0.057, 0.034],
            left = [x + s * 0.002, -0.093, 0.039],
            right = [x + s * 0.023, -0.078, 0.034];
          tri(base, left, end, cloth);
          tri(base, end, right, dusk ? 0x93bedc : 0xe76539);
          rod(base, end, 0.0012, 0.0007, gold, 4);
        }
      }),
    ];
    const fitOrnaments = fitModules(haft, clamp, bezel, tiers);
    const edge = new T.Mesh(shapes().geometry(), new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true }));
    edge.name = 'forge-mark';
    let current, profile = [];
    function refreshMark() {
      edge.visible = q >= 2 || Object.hasOwn(sigils, current.sigil);
      if (!edge.visible) return;
      const pigment = steel.uniforms.crystal.value.clone().multiplyScalar(1.2);
      edge.geometry.dispose();
      edge.geometry = inlay(current, pigment, ...profile);
    }
    head.add(edge);
    part(group, 'leather', (rod, tri, sleeve) => {
      const wrist = [0.062, -0.054, 0.066],
        elbow = [0.236, -0.235, 0.32];
      const cuff = (t) => wrist.map((x, k) => x + t * (elbow[k] - x));
      sleeve(
        [
          [elbow, 0.087, cloth],
          [cuff(0.32), 0.067, cloth],
          [cuff(0.26), 0.07, dye],
          [cuff(0.226), 0.069, alloy],
          [cuff(0.195), 0.067, dark],
          [cuff(0.111), 0.064, dye],
          [cuff(0.075), 0.063, hide],
          [cuff(0.047), 0.062, alloy],
          [wrist, 0.054, dark],
        ],
        12,
      );
      sleeve(
        [
          [0.075, -0.054, 0.073],
          [0.051, -0.038, 0.043],
          [0.041, -0.016, 0.015],
          [0.033, 0.022, 0.002],
          [0.028, 0.043, -0.009],
        ].map((p, i) => [p, [0.044, 0.05, 0.046, 0.043, 0.032][i], hide, 0.98]),
        12,
      );
      // Four fingers curl around the far side, then taper into the pad facing the eye.
      for (let i = 0; i < 4; i++) {
        const y = 0.038 - 0.024 * i,
          r = [0.0145, 0.015, 0.014, 0.012][i],
          tip = -0.002 - i * 0.002;
        sleeve(
          [
            [[0.035, y, -0.007], r * 1.15, hide],
            [[0.004, y, -0.032], r, dark],
            [[-0.022, y, -0.03], r, hide],
            [[-0.034, y, -0.012], r, suede],
            [[-0.035, y + 0.001, 0.008], r * 0.88, hide],
            [[-0.031, y + 0.002, 0.02], r, suede],
            [[-0.018, y + 0.001, 0.03], r, suede],
            [[tip, y, 0.033], r * 0.8, hide],
            [[tip + 0.005, y, 0.034], r * 0.37, dark],
          ],
          9,
        );
        for (let j = 0; j < 3; j++) {
          const x = -0.033 + j * 0.006;
          rod(
            [x, y + 0.006, 0.031 + 0.004 * j],
            [x + 0.003, y + 0.006, 0.033 + 0.004 * j],
            0.0011,
            0.001,
            braid,
            4,
          );
        }
      }
      sleeve(
        [
          [[0.063, -0.024, 0.033], 0.026, hide],
          [[0.061, -0.004, 0.05], 0.028, hide],
          [[0.049, 0.019, 0.058], 0.026, suede],
          [[0.024, 0.036, 0.052], 0.023, suede],
          [[0.006, 0.049, 0.041], 0.021, hide],
          [[-0.012, 0.055, 0.027], 0.017, hide],
          [[-0.018, 0.055, 0.019], 0.009, dark],
        ],
        12,
      );
      for (let i = 0; i < 6; i++) {
        const x = 0.052 - 0.005 * i,
          y = 0.002 + 0.006 * i;
        rod([x, y, 0.078], [x - 0.003, y + 0.004, 0.078], 0.0012, 0.0011, braid, 4);
      }
    });
    const heat = [0, 0x6b0f05, 0xe65c08, 0xffdf35].map((x) => new T.Color(x));
    function cutProfile(...args) {
      head.geometry.dispose();
      profile = args;
      head.geometry = blade(...args);
      refreshMark();
    }
    function update(pick, sections) {
      const { tier: rank = tier, q: plus = q, cut = 0.7, edge: grind = 0.7 } = pick;
      tier = T.MathUtils.clamp(rank | 0, 0, 4);
      q = T.MathUtils.clamp(plus | 0, 0, 4);
      current = { ...pick, tier, q };
      const u = steel.uniforms;
      u.tier.value = tier;
      u.detail.value = q / 4;
      u.crystal.value.setHex(tierColors[tier]);
      u.craft.value.set(cut - 0.7, grind - 0.7);
      if (q) fitOrnaments();
      tiers.forEach((m, i) => (m.visible = q > i));
      if (sections && sections !== (profile[0] || target)) cutProfile(sections);
      else refreshMark();
    }
    update({ tier, q });
    const tool = {
      update,
      // Legacy preview controls count from 1, server refinements from +0.
      quality(level) {
        update({ ...current, q: level - 1 });
      },
      finish(trace, notch) {
        this.cut(finishedSections(trace, notch));
      },
      cut: cutProfile,
      temperature(value) {
        const t = T.MathUtils.clamp(value, 0, 1) * 3,
          i = Math.min(2, Math.floor(t));
        steel.uniforms.heat.value.copy(heat[i]).lerp(heat[i + 1], t - i);
      },
    };
    equipped.set(group, tool);
    return tool;
  }
  function foliage(hanging) {
    const { tri, rod, geometry } = shapes();
    for (let i = 0; i < 12; i++) {
      const t = i * 2.4,
        x = Math.cos(t),
        z = Math.sin(t),
        h = 0.16 + (0.28 * (i % 5)) / 5,
        r = 0.19 + (0.17 * (i % 3)) / 3;
      const base = [0, -0.035, 0],
        mid = [x * r * 0.48, h * 0.83, z * r * 0.48],
        tip = [r * x, h, r * z];
      for (const side of [-1, 1]) {
        const p = [mid[0] + side * z * 0.046, h * 0.64, mid[2] - side * x * 0.046];
        const green = dusk ? [0x436b91, 0x749eae] : [0x476c3c, 0x94ae52];
        tri(base, p, mid, green[side === 1 ? 0 : 1]);
        tri(mid, p, tip, green[side === 1 ? 1 : 0]);
      }
      if (i % 3 === 0) {
        const p = [x * 0.16, 0.28 + i * 0.034, z * 0.16];
        rod(base, p, 0.007, 0.004, dusk ? 0x9384b2 : 0x729046, 3);
        for (let j = 0; j < 4; j++) {
          const q = t + j * 1.57;
          rod(
            p,
            [p[0] + 0.048 * Math.cos(q), p[1] + 0.07, p[2] + 0.048 * Math.sin(q)],
            0.021,
            0,
            dusk ? 0xf4a7ff : 0xffd66d,
            4,
          );
        }
      }
    }
    if (hanging) {
      const vine = shapes();
      for (let i = 0; i < 4; i++) {
        const x = i * 0.17 - 0.25,
          h = 0.55 + ((i * 7) % 5) * 0.29;
        vine.rod([x, -0.09, 0], [x, h, 0], 0.015, 0.004, 0x405648, 3);
        for (let j = 0; j < 7; j++) {
          const y = (h * j) / 7,
            s = j % 2 ? 1 : -1;
          vine.tri(
            [x, y, 0],
            [x + s * 0.115, y + 0.065, 0.04],
            [x + s * 0.065, y + 0.2, 0],
            dusk ? 0x9077bc : 0x6a8f40,
          );
        }
        vine.rod([x, h, 0], [x, h + 0.14, 0], 0.042, 0, dusk ? 0xeac0ff : 0xffdd86, 5);
      }
      return vine.geometry();
    }
    return geometry();
  }
  function groundCover() {
    const { tri, geometry } = shapes();
    for (let i = 0; i < 26; i++) {
      const t = i * 2.4,
        x = Math.cos(t),
        z = Math.sin(t),
        r = (i % 7) * 0.069;
      const h = 0.085 + 0.19 * (1 - r * 2) + 0.05 * Math.sin(i * 5);
      const a = [x * r, -0.045, z * r],
        top = [x * (r + 0.117), h, z * (r + 0.117)];
      tri(
        a,
        [x * r + z * 0.052, 0.02, z * r - x * 0.052],
        top,
        (dusk ? [0x4d638b, 0x7e9dcc, 0x619dcb] : [0x768649, 0x9ea451, 0xd9c264])[i % 3],
      );
    }
    return geometry();
  }
  function ledge() {
    const kit = shapes();
    for (const [x, z, r] of [
      [-0.19, 0, 0.46],
      [0.28, 0.12, 0.28],
      [0.12, -0.28, 0.16],
    ]) {
      profile(
        kit,
        [
          [x, -r, z, r * 0.72],
          [x, r * 0.11, z, r, dusk ? 0x353754 : 0x35473d],
          [x + r * 0.17, r * 0.47, z, r * 0.72, dusk ? 0x4d5169 : 0x596047],
          [x + r * 0.36, r * 0.67, z - r * 0.24, 0, dusk ? 0x847cb1 : 0x99a660],
        ],
        6,
        0.27,
      );
    }
    return kit.geometry();
  }
  // Revolved profile with open ends hidden inside neighbouring rings. Axis is +Y.
  // Each ring can shift and ripple, breaking up straight silhouettes in the hall.
  function profile(kit, rings, N, ripple = 0) {
    let last = null;
    for (const [x, y, z, r, col] of rings) {
      const next = [];
      for (let i = 0; i < N; i++) {
        const a = (i * tau) / N,
          k = r * (1 + ripple * Math.sin(a * 3 + 0.55));
        next.push([x + k * Math.cos(a), y + r * ripple * Math.cos(a * 2 + 0.23), z + k * Math.sin(a)]);
      }
      if (last)
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          kit.tri(last[i], next[i], last[j], col);
          if (r) kit.tri(last[j], next[i], next[j], col);
        }
      last = next;
    }
  }
  function grove() {
    const kit = shapes();
    if (dusk) {
      // Blue hanging bells, carried on a single bent stem with gold stamens.
      profile(
        kit,
        [
          [0, -0.15, 0, 0.3],
          [0.14, 0.58, 0, 0.126, 0x44365d],
          [0, 1.35, 0, 0.082, 0x32405a],
          [-0.44, 2.34, 0.06, 0.063, 0x41546b],
          [-0.14, 3, 0.03, 0.018, 0x3d717b],
        ],
        6,
      );
      for (let i = 0; i < 3; i++) {
        const x = [0.62, -0.84, 0.29][i],
          y = [1.59, 2.51, 3.09][i],
          z = [0.12, 0.02, 0.09][i],
          r = [0.37, 0.49, 0.28][i];
        kit.rod([-0.26, y - 0.39, 0], [x, y, z], 0.054, 0.025, 0x417478, 4);
        profile(
          kit,
          [
            [x, y - r * 1.68, z, 0.024],
            [x, y - r * 1.29, z, r * 0.54, 0x9efbff],
            [x, y - r * 1.15, z, r, 0x4cded9],
            [x, y - r * 1.05, z, r * 0.93, 0xb2fff0],
            [x, y - r * 0.31, z, r * 0.56, 0x43839a],
            [x, y, z, 0, 0x4a5278],
          ],
          7,
          0.135,
        );
        for (let j = 0; j < 3; j++)
          kit.tri(
            [x - 0.06, y - r * 1.3, z],
            [x + 0.06, y - r * 1.29, z],
            [x + (j - 1) * 0.13, y - r * (2.1 + 0.42 * (j % 2)), z + 0.076],
            0xfbe5a4,
          );
      }
    } else {
      // Shelf fungi with ochre caps, lit gills and a scalloped ivory rim.
      for (let i = 0; i < 2; i++) {
        const x = i ? 0.59 : -0.26,
          z = i ? 0.38 : 0,
          y = i ? 1.33 : 2.64,
          r = i ? 0.55 : 1.02;
        profile(
          kit,
          [
            [x * 0.27, -0.18, z, 0.26],
            [x * 0.81, y * 0.31, z - 0.13, 0.107, 0x463538],
            [x * 1.11, y * 0.74, z, 0.082, 0x88604a],
            [x, y - 0.16, z, 0.16, 0xb99265],
          ],
          6,
          0.1,
        );
        profile(
          kit,
          [
            [x, y - 0.24, z, 0.12],
            [x, y - 0.11, z, r * 0.76, 0xffbc52],
            [x, y - 0.04, z, r, 0xf6d682],
            [x, y + 0.023, z, r, 0xffe3b0],
            [x + 0.045, y + r * 0.26, z, r * 0.86, 0xb24424],
            [x + 0.06, y + r * 0.46, z, r * 0.51, 0xdf6631],
            [x + 0.1, y + r * 0.52, z, 0, 0xf08d49],
          ],
          9,
          0.096,
        );
        for (let j = 0; j < 8; j++) {
          const t = (j * tau) / 8;
          kit.tri(
            [x, y - 0.22, z],
            [x + r * 0.87 * Math.cos(t), y - 0.104, z + r * 0.87 * Math.sin(t)],
            [x + r * 0.83 * Math.cos(t + 0.12), y - 0.104, z + r * 0.83 * Math.sin(t + 0.12)],
            0xe67b39,
          );
        }
      }
    }
    return kit.geometry();
  }
  function gateway() {
    const { rod, tri, geometry } = shapes(),
      post = dusk ? 0x454561 : 0x744531;
    for (const side of [-1, 1]) {
      const x = 1.74 * side;
      rod([x * 1.08, -1.35, 0], [x * 0.94, 3.43, 0], 0.18, 0.13, post, 6);
      rod([x, 2.24, 0], [x * 0.46, 3.33, 0], 0.1, 0.14, post, 5);
      for (const y of [0.17, 0.33, 2.36, 3.02, 3.18]) {
        const m = x * (1.04 - 0.029 * y);
        rod([m, y, 0], [m, y + 0.083, 0], 0.191, 0.191, y === 0.33 ? cloth : 0xb5854f, 7);
      }
      const a = x * 0.72;
      rod([a, 3.28, 0], [a, 2.58, 0], 0.019, 0.017, wood, 4);
      rod([a, 2.58, 0], [a, 2.35, 0], 0.06, 0.155, 0xf4a354, 6);
      rod([a, 2.35, 0], [a, 2.1, 0], 0.155, 0.05, 0xffe8a0, 6);
      rod([a, 2.12, 0], [a, 2.03, 0], 0.078, 0.052, wood, 6);
    }
    rod([-2.12, 3.35, 0], [2.12, 3.35, 0], 0.15, 0.14, post, 6);
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.38;
      tri(
        [x - 0.17, 3.25, 0.09],
        [x + 0.17, 3.25, 0.09],
        [x + 0.05, 3.03 - 0.09 * (i % 2), 0.12],
        i % 2 ? cloth : gold,
      );
    }
    return geometry();
  }
  function mineral(id) {
    const { rod, geometry } = shapes();
    rod([0, -0.13, 0], [0, 0.083, 0], 0.29, 0.188, 0x24323f, 8, 0.82);
    const sides = [0, 8, 4, 5, 6][id],
      h = [0, 0.14, 0.31, 0.22, 0.42][id] * (dusk ? 1.42 : 1);
    for (let i = 0; i < id; i++) {
      const x = i ? Math.cos(i * 2.1) * 0.11 : 0,
        z = i ? Math.sin(i * 2.1) * 0.11 : 0;
      const r = i ? 0.031 : 0.074,
        tip = i ? 0.7 * h : h;
      if (dusk) {
        const lean = 0.108 + i * 0.041;
        rod([x, 0.045, z], [x + lean, tip + 0.1, z], r * 1.45, r, id === 1 ? 0xe59745 : palette[id], sides);
        rod([x + lean, tip + 0.1, z], [x + lean + 0.068, tip + 0.226, z], r, 0, palette[id], sides);
        continue;
      }
      rod([x, 0.075, z], [x, tip - 0.024, z], r * 1.45, r * 1.07, 0x193949, sides);
      rod([x, tip - 0.024, z], [x * 1.4, tip, z], r * 1.08, r, palette[id], sides);
      rod([x * 1.4, tip, z], [x * 1.5, tip + 0.013, z], r, r * 0.42, id === 1 ? 0xacfce3 : palette[id], sides);
    }
    return geometry();
  }
  // One batch of camera-facing glints and halos. Depth testing keeps these behind rock.
  function sprites(scene) {
    const geo = new T.BufferGeometry(),
      coords = new Float32Array(1200),
      styles = new Float32Array(1200);
    geo.setAttribute('position', new T.BufferAttribute(coords, 3));
    geo.setAttribute('style', new T.BufferAttribute(styles, 3));
    const mat = new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader: `attribute vec3 style; varying vec3 kind;uniform float time;
      void main(){
        kind=style;vec4 eye=modelViewMatrix*vec4(position,1.);
        float pulse=.5+.5*sin(time*3.2+style.z);
        kind.z=style.x<.5?.15+.85*pulse*pulse*pulse:1.;
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(style.y/max(.1,-eye.z),3.,240.);
      }`,
      fragmentShader: `varying vec3 kind;
      void main(){
        vec2 p=abs(gl_PointCoord*2.-1.);
        float r=length(p);
        float a=max(0.,1.-r);
        if(kind.x<.5)a*=min(1.,.068/(min(p.x,p.y)+.005))*kind.z;
        else a=a*a*.29;
        gl_FragColor=vec4(kind.x>1.5?${dusk ? 'vec3(1.,.48,.08)' : 'vec3(.12,1.,.78)'}:vec3(1.,.68,.22),a);
      }`,
    });
    const points = new T.Points(geo, mat);
    points.frustumCulled = false;
    scene.add(points);
    let count = 0;
    return {
      reset() {
        count = 0;
      },
      put(p, kind, size) {
        if (count >= 400) return;
        p.toArray(coords, count * 3);
        styles.set([kind, size, p.x * 31 + p.y * 18], count++ * 3);
      },
      commit() {
        geo.setDrawRange(0, count);
        geo.attributes.position.needsUpdate = geo.attributes.style.needsUpdate = true;
      },
    };
  }
  let townScene, drawBench;
  function workbench(draw) {
    if (!townScene) return false;
    drawBench = draw;
    return true;
  }
  function landscape(scene, paths, hash, chunkWidth) {
    townScene = scene;
    const chunks = new Map(),
      anchors = [],
      lamps = [],
      pools = {},
      points = sprites(scene),
      mat = paint();
    function pool(name, geo, max) {
      const m = (pools[name] = new T.InstancedMesh(geo, mat, max));
      m.count = 0;
      m.frustumCulled = false;
      m.name = name;
      scene.add(m);
    }
    pool('grass', groundCover(), 145);
    pool('ledge', ledge(), 63);
    pool('grove', grove(), 9);
    pool('fern', foliage(false), 46);
    pool('vine', foliage(true), 32);
    pool('arch', gateway(), 9);
    for (let i = 1; i <= 4; i++) pool(i, mineral(i), 32);
    const up = new V(0, 1, 0);
    const aisles = [];
    for (const path of paths) {
      for (let i = 0; i < 6; i++) aisles.push(path[i]);
      const { x, z } = path[0];
      aisles.push({ x: x * 0.77, z: z * 0.77 }, { x: x * 0.55, z: z * 0.55 });
    }
    for (const path of paths)
      for (let i = 6; i < path.length - 2; i += 15) {
        const p = path[i],
          next = path[i + 2];
        if (p.big || p.r < 2.2) continue;
        const yaw = Math.atan2(p.x - next.x, p.z - next.z),
          y = p.y - p.r * 0.62;
        anchors.push(['arch', new V(p.x, y, p.z), up, 1, yaw]);
        for (const s of [-1, 1])
          lamps.push(new V(p.x + s * 1.25 * Math.cos(yaw), y + 2.34, p.z - s * 1.25 * Math.sin(yaw)));
      }
    const frustum = new T.Frustum(),
      projection = new T.Matrix4(),
      forward = new V(),
      previous = new V(),
      last = new V(),
      dummy = new T.Object3D();
    let dirty = true,
      aspect;
    function refresh(camera) {
      const p = camera.position;
      camera.getWorldDirection(forward);
      if (!dirty && last.distanceToSquared(p) < 0.16 && previous.dot(forward) > 0.998 && aspect === camera.aspect)
        return;
      previous.copy(forward);
      last.copy(p);
      dirty = false;
      aspect = camera.aspect;
      frustum.setFromProjectionMatrix(
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      for (const m of Object.values(pools)) m.count = 0;
      points.reset();
      function visible(pos, r) {
        return frustum.planes.every((plane) => plane.distanceToPoint(pos) > -r);
      }
      function put([name, pos, n, size, yaw]) {
        const arch = name === 'arch';
        // Keep cosmetic undergrowth out of the stalls and the approach to them.
        if (!arch && typeof name === 'string' && name !== 'hint' && name !== 'vine') {
          if (pos.distanceToSquared(stalls.sell.value) < 5.3 || pos.distanceToSquared(stalls.forge.value) < 5.3)
            return;
          if (name === 'grove' && Math.abs(pos.x) < 6 && pos.z > 3 && pos.z < 13) return;
        }
        // No colliders on visual props. Always leave room to walk through a cluster.
        if (name === 'grove' && (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2 < 2.7) return;
        if (p.distanceToSquared(pos) > (arch ? 625 : 256) || !visible(pos, arch ? 5 : 2)) return;
        if (name === 'hint') {
          points.put(pos, 0, size);
          return;
        }
        const m = pools[name];
        if (m.count >= m.instanceMatrix.count) return;
        dummy.position.copy(pos);
        dummy.quaternion.setFromUnitVectors(up, n);
        dummy.rotateY(yaw);
        dummy.scale.setScalar(size);
        dummy.updateMatrix();
        m.setMatrixAt(m.count++, dummy.matrix);
        if (typeof name === 'number') {
          const cap = dummy.position.addScaledVector(n, (dusk ? 0.38 : 0.165) * size);
          points.put(cap, 2, 215 * size);
          if (size > 0.82) points.put(cap, 0, 61 * size);
        }
      }
      for (const a of anchors) put(a);
      for (const lamp of lamps) if (visible(lamp, 1) && p.distanceToSquared(lamp) < 400) points.put(lamp, 1, 840);
      for (const { items, mesh } of chunks.values()) {
        const box = mesh.geometry.boundingBox;
        // Sphere testing alone overdraws tall, narrow columns beyond the fog.
        const distance = box.distanceToPoint(p);
        mesh.visible = distance < 26;
        if (distance < 19) for (const item of items) put(item);
      }
      points.commit();
      for (const m of Object.values(pools)) {
        m.visible = m.count > 0;
        m.instanceMatrix.needsUpdate = true;
      }
    }
    function decorate(items, attr, k, x, y, z, fn, ore, fresh, h, prox, lights) {
      const n = fn.negate(),
        pos = new V(x, y, z),
        yaw = hash(x, z) * tau;
      let warmth = 0;
      for (const l of lights) warmth += 0.84 / (1 + pos.distanceToSquared(l) * 2.2);
      for (let i = k + 1; i < k + 9; i += 3) attr[i] = warmth;
      if (fresh && ore) {
        if (h < (dusk ? 0.32 : 0.6)) items.push([ore, pos, n, 0.55 + h * 1.1, yaw]);
        return;
      }
      // Proximity is a read-only visual hint. Skip most queries on natural rock.
      if (ore || h < 0.14) {
        const proximity = ore ? 1 : T.MathUtils.smoothstep(2.7 - prox(x, y, z)[0], 0, 2.7);
        if (h < proximity * (ore ? 0.29 : 0.12))
          items.push(['hint', pos.clone().addScaledVector(n, 0.036), n, 46 + 80 * proximity]);
      }
      if (fresh) return;
      const radial = x * x + z * z;
      if (
        n.y > 0.77 &&
        h > 0.49 &&
        h < 0.503 &&
        radial > 53 &&
        radial < 161 &&
        !aisles.some((a) => (x - a.x) ** 2 + (z - a.z) ** 2 < 8.4)
      )
        items.push(['grove', pos, up, 0.64 + hash(z, y) * 0.59, yaw]);
      else if (n.y > 0.44 && n.y < 0.94 && h > 0.32 && h < 0.446)
        items.push(['ledge', pos, n, 0.46 + hash(y, x) * 0.66, yaw]);
      else if (n.y > 0.67 && h > 0.57 && h < 0.678) items.push(['grass', pos, n, 0.33 + hash(z, y) * 1.08, yaw]);
      else if (n.y > 0.68 && h > 0.17 && h < 0.19) items.push(['fern', pos, n, 0.55 + hash(x, y) * 1.13, yaw]);
      else if (n.y < -0.64 && h > 0.24 && h < (dusk ? 0.273 : 0.256))
        items.push(['vine', pos, new V(0, -1, 0), 0.41 + hash(y, z) * 0.65, yaw]);
    }
    // Border vertices belong to both chunks. Average only their visual normals
    // and share the contact shadow, including on remesh and eviction.
    const borders = new Map();
    function blend(edge) {
      const n = new V();
      let shadow = 0;
      for (const v of edge) {
        n.add(v.n);
        shadow = Math.max(shadow, v.shadow);
      }
      n.normalize();
      for (const { attr, indices } of edge) {
        for (const i of indices) {
          n.toArray(attr.normal.array, i);
          attr.strata.array[i + 2] = shadow;
        }
        attr.normal.needsUpdate = attr.strata.needsUpdate = true;
      }
    }
    function drop(key) {
      const chunk = chunks.get(key);
      if (!chunk) return;
      for (const [k, v] of chunk.border) {
        const edge = borders.get(k);
        edge.delete(v);
        if (edge.size) blend(edge);
        else borders.delete(k);
      }
      chunks.delete(key);
      dirty = true;
    }
    function set(key, items, mesh) {
      drop(key);
      const attr = mesh.geometry.attributes,
        pos = attr.position.array,
        border = new Map();
      mesh.geometry.computeBoundingBox();
      const inside = (x) => Math.abs(x / chunkWidth - Math.round(x / chunkWidth)) > 1e-5;
      for (let i = 0; i < pos.length; i += 3) {
        if (inside(pos[i]) && inside(pos[i + 2])) continue;
        const k = pos[i] + ',' + pos[i + 1] + ',' + pos[i + 2];
        if (!border.has(k))
          border.set(k, {
            attr,
            indices: [],
            n: new V().fromArray(attr.normal.array, i),
            shadow: attr.strata.array[i + 2],
          });
        border.get(k).indices.push(i);
      }
      for (const [k, v] of border) {
        if (!borders.has(k)) borders.set(k, new Set());
        const edge = borders.get(k);
        edge.add(v);
        if (edge.size > 1) blend(edge);
      }
      chunks.set(key, { items, border, mesh });
      dirty = true;
    }
    function contact(items, pos, attr) {
      // Marching cubes emits whole Z slices in order. Index their extents once
      // so that a pebble on one side never scans the entire rock face.
      const ranges = new Map();
      for (let i = 0; i < pos.length; i += 3) {
        const z = Math.floor(pos[i + 2]);
        if (!ranges.has(z)) ranges.set(z, [i, i]);
        else ranges.get(z)[1] = i;
      }
      for (const [name, p, , s] of items) {
        if (name === 'hint' || name === 'vine' || name === 'grass') continue;
        const r = 0.24 + (name === 'grove' ? 1.21 : 0.52) * s;
        let start = pos.length,
          end = -1;
        for (let z = Math.floor(p.z - r); z <= Math.floor(p.z + r); z++) {
          const span = ranges.get(z);
          if (span) {
            start = Math.min(start, span[0]);
            end = Math.max(end, span[1]);
          }
        }
        for (let i = start; i <= end; i += 3) {
          const dx = pos[i] - p.x;
          if (Math.abs(dx) > r) continue;
          const d = (dx * dx + (pos[i + 1] - p.y) ** 2 + (pos[i + 2] - p.z) ** 2) / (r * r);
          if (d < 1) attr[i + 2] = Math.max(attr[i + 2], 1 - d);
        }
      }
    }
    return {
      refresh,
      decorate,
      contact,
      near: (x, z) => lamps.filter((l) => Math.abs(l.x - x) < 9 && Math.abs(l.z - z) < 9),
      set,
      drop,
      commit() {
        uniforms.time.value = performance.now() / 1000;
      },
    };
  }
  return {
    dusk,
    station,
    miner,
    setPick,
    finishPick,
    workbench,
    renderBench(renderer) { if (!drawBench) return false; drawBench(renderer); return true; },
    palette,
    tierColors,
    ready,
    tint,
    rock,
    landscape,
    equip,
    blade,
    target,
    fog,
  };
})();
