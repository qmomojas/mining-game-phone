// 手機輸入、計時、量精準度。成功率與錘擊結果由伺服器決定。
// 量測與 web/js/forgeui.js 保持一致。workbench 僅讀取這些數值繪圖。
(function (root) {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
    lerp = (a, b, t) => a + (b - a) * t;
  // 鎬頭的輪廓（單位：0–1），切割時沿著它走一圈
  const PROFILE = (() => {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const u = i / 40,
        a = lerp(-2.6, -0.55, u);
      pts.push([0.5 + Math.cos(a) * 0.42, 0.78 + Math.sin(a) * 0.42]);
    } // 上緣弧
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      pts.push([lerp(0.5 + Math.cos(-0.55) * 0.42, 0.62, u), lerp(0.78 + Math.sin(-0.55) * 0.42, 0.62, u)]);
    } // 右尖回來
    for (let i = 0; i <= 30; i++) {
      const u = i / 30,
        a = lerp(-0.62, -2.52, u);
      pts.push([0.5 + Math.cos(a) * 0.24, 0.78 + Math.sin(a) * 0.24]);
    } // 下緣弧
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      pts.push([
        lerp(0.5 + Math.cos(-2.52) * 0.24, 0.5 + Math.cos(-2.6) * 0.42, u),
        lerp(0.78 + Math.sin(-2.52) * 0.24, 0.78 + Math.sin(-2.6) * 0.42, u),
      ]);
    }
    // 每點的累積長度和法線
    let L = 0;
    const out = pts.map((p, i) => {
      if (i) L += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
      return { x: p[0], y: p[1], s: L };
    });
    out.forEach((p, i) => {
      const a = out[Math.max(0, i - 1)],
        b = out[Math.min(out.length - 1, i + 1)],
        dx = b.x - a.x,
        dy = b.y - a.y,
        l = Math.hypot(dx, dy) || 1;
      p.nx = dy / l;
      p.ny = -dx / l;
    });
    out.L = L;
    return out;
  })();
  function at(s) {
    const P = PROFILE;
    s = clamp(s, 0, P.L);
    let i = 1;
    while (i < P.length - 1 && P[i].s < s) i++;
    const a = P[i - 1],
      b = P[i],
      t = (s - a.s) / (b.s - a.s || 1);
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), nx: lerp(a.nx, b.nx, t), ny: lerp(a.ny, b.ny, t) };
  }

  function make(cv) {
    let st = null,
      view = null;
    function begin(step, info = {}) {
      const previous = st;
      const quick = info.pace === 'quick';
      st = { step, t: 0, info, quick, done: false };
      if (step === 'cut')
        Object.assign(st, {
          dur: quick ? 5 : 11, dev: 0, devSum: 0, n: 0, notch: 0, trail: [], jit: 0, jv: 0,
          drift: quick ? Math.random() * Math.PI * 2 : 0,
        });
      if (step === 'edge')
        Object.assign(st, {
          dur: quick ? 7 : 24,
          seg: new Array(12).fill(0),
          heat: 0,
          cracks: 0,
          over: false,
          pos: 0.5,
          press: 0,
        });
      if (step === 'hammer')
        Object.assign(st, {
          phase: 0,
          period: 1.25,
          last: null,
          q: info.q || 0,
          fail: info.fail,
          cost: info.cost,
          glow: 0,
          shake: 0,
          wait: false,
        });
      if (step === 'quench') Object.assign(st, { dur: 7, still: 0, steam: 0 });
      cv.classList.add('on');
      if (!view && root.THREE) view = workbench(cv, PROFILE, at);
      if (view) view.begin(st, previous);
    }
    function close() {
      if (view && st) {
        root.Grotto?.workbench?.(null);
        if (st.step === 'quench' && st.done) root.Grotto?.finishPick?.(view.trace);
      }
      st = null;
      cv.classList.remove('on');
    }
    // 輸入：rel＝相對這一步開始時的手機轉動 {yaw, pitch, roll}（弧度，手機座標）；gesture＝手勢事件
    let rel = { yaw: 0, pitch: 0, roll: 0 },
      wobble = 0;
    function input(r) {
      if (r.rel) {
        const w =
          Math.abs(r.rel.yaw - rel.yaw) + Math.abs(r.rel.pitch - rel.pitch) + Math.abs(r.rel.roll - rel.roll);
        wobble = wobble * 0.8 + w;
        rel = r.rel;
      }
      if (r.gesture && st && st.step === 'hammer' && !st.wait && !st.boom) {
        const ph = st.phase,
          timing = 1 - clamp(Math.min(ph, 1 - ph) / 0.22, 0, 1),
          s = r.gesture.s ?? 0.7,
          force = 1 - clamp(Math.abs(s - 0.65) / 0.45, 0, 1);
        const prec = +(0.15 + 0.85 * (0.7 * timing + 0.3 * force)).toFixed(2);
        st.wait = true;
        st.lastPrec = prec;
        if (view) view.hit();
        return { step: 'hammer', prec, timing, force };
      }
      return null;
    }
    function result(r) {
      if (!st) return;
      if (r.boom) {
        st.boom = 1;
        st.wait = false;
      } else if (r.ok) {
        st.q = r.q;
        st.fail = r.next;
        st.cost = r.cost;
        st.glow = 1;
        st.wait = false;
        st.attr = r.attrName;
      } else st.wait = false;
    }

    function frame(dt) {
      if (!st) return null;
      st.t += dt;
      let ev = null;
      if (st.step === 'cut') {
        const prog = clamp(st.t / st.dur, 0, 1),
          s = prog * PROFILE.L,
          p = at(s);
        if (st.quick) {
          // 每次切割只抽一次起始相位。兩段平滑偏移讓玩家能預判和修正，避免低幀率時砂輪亂跳。
          st.jit = 0.027 * Math.sin(st.t * 2.4 + st.drift) + 0.006 * Math.sin(st.t * 5.2);
          st.dev = clamp(st.jit - rel.roll * 0.068, -0.09, 0.09);
        } else {
          st.jv += (Math.random() - 0.5) * 0.35 * dt;
          st.jv *= 0.96;
          st.jit = clamp(st.jit + st.jv, -0.03, 0.03);
          st.dev = clamp(-rel.roll * 0.12 + st.jit, -0.09, 0.09);
        }
        const cx = p.x + p.nx * st.dev,
          cy = p.y + p.ny * st.dev;
        st.trail.push([cx, cy, st.dev]);
        if (st.t < st.dur) {
          st.devSum += Math.abs(st.dev);
          st.n++;
          if (st.dev < -0.035) st.notch += dt;
        }
        const acc = st.n ? clamp(1 - st.devSum / st.n / 0.07, 0, 1) : 1;
        if (st.t >= st.dur && !st.done) {
          st.done = true;
          ev = { step: 'cut', acc: +acc.toFixed(3), notch: st.notch > 0.25 };
        }
      } else if (st.step === 'edge') {
        // 純觸控搖桿共用半徑，斜推也要能同時抵達刃尖和磨出火花。
        st.pos = clamp(0.5 - rel.yaw * (st.quick ? 1.5 : 1.1), 0, 1);
        st.press = clamp(-rel.pitch / (st.quick ? 0.36 : 0.5), 0, 1);
        const i = Math.min(11, Math.floor(st.pos * 12));
        if (st.press > 0.05 && st.t < st.dur) {
          // 快速模式每段約 0.29 秒磨完。兩次 2 秒的掃磨，中間抬起 1 秒散熱。
          st.seg[i] = Math.min(1.8, st.seg[i] + st.press * dt * (st.quick ? 3.4 : 0.9));
        }
        const warming = st.quick ? st.press * 0.85 - 0.5 : st.press * 0.55 - 0.32;
        st.heat = clamp(st.heat + warming * dt, 0, 1.2);
        if (st.heat >= 1 && !st.over) {
          st.over = true;
          st.cracks++;
        }
        if (st.heat < 0.7) st.over = false;
        const cov = st.seg.reduce((a, v) => a + Math.min(1, v), 0) / 12,
          overg = st.seg.filter((v) => v > 1.4).length / 12;
        const acc = clamp(cov - overg * 0.5 - st.cracks * 0.08, 0, 1);
        if ((cov >= 0.999 || st.t >= st.dur) && !st.done) {
          st.done = true;
          ev = { step: 'edge', acc: +acc.toFixed(3), cracks: st.cracks };
        }
      } else if (st.step === 'hammer') {
        st.shake *= 0.85;
        if (!st.boom && st.glow > 0) st.glow -= dt;
        if (!st.wait && !st.boom) st.phase = (st.phase + dt / st.period) % 1;
        if (st.boom) st.boom += dt;
      } else if (st.step === 'quench') {
        const down = rel.pitch < -0.9 || Math.abs(rel.roll) > 2.2;
        // 入水動作本身不算晃動，按住一秒就能完成；入水後仍需拿穩。
        if (st.quick && down && !st.dipped) wobble = 0;
        st.dipped = down;
        const steady = wobble < 0.06;
        st.still = down && steady ? st.still + dt : Math.max(0, st.still - dt * 2);
        if (st.still >= 1 && !st.done) {
          st.done = true;
          ev = { step: 'quench', ok: true };
        }
        if (st.t > 12 && !st.done) {
          st.done = true;
          ev = { step: 'quench', ok: true, late: true };
        } // 怎麼樣都插不進去：還是讓它完成，不卡關
      }
      if (view) view.frame(st, dt, rel, wobble);
      if (ev?.step === 'cut' && view?.trace) {
        const { back, edge } = view.trace;
        const compact = v => +v.toFixed(4);
        ev.trace = { back:Array.from(back, compact), edge:Array.from(edge, compact) };
      }
      return ev;
    }
    return {
      begin,
      close,
      input,
      result,
      frame,
      get step() {
        return st && st.step;
      },
      get state() {
        return st;
      },
    };
  }

  // A single-pass, orthographic workbench. ForgeScene owns all inputs and scoring.
  function workbench(cv, profile, at) {
    const T = root.THREE;
    const art = root.Grotto || {};
    const dusk = art.dusk;
    const ink = dusk ? 0x1b2139 : 0x232026;
    const oak = dusk ? 0x514059 : 0x7d4230;
    const strap = dusk ? 0x385b88 : 0xab3a27;
    const gold = 0xf4bd69,
      copper = 0xb36a3c,
      iron = 0x505a68;
    const TAU = 2 * Math.PI;
    const saturate = (v) => Math.max(0, Math.min(1, v));
    // Visual scatter has its own repeatable sequence. Never draw from the cutter's RNG.
    const noise = (i) => {
      const h = Math.sin(i * 512.145 + 3) * 9827.27;
      return h - Math.floor(h);
    };
    const X = (u) => (u - 0.5) * 2.8,
      Z = (v) => (v - 0.47) * 2.8;
    const scene = new T.Scene();
    scene.background = new T.Color(ink);
    // The live game hands us its existing WebGL renderer. Only an isolated
    // canvas preview needs to own a renderer and composite into the HUD.
    let shared = false, preview = null, quality = 0;
    const camera = new T.OrthographicCamera(-2, 2, 1, -1, 0.1, 20);
    const g = cv.getContext('2d');
    const colors = art.tierColors || [0xacbdc7, 0x54eddb, 0x8de77c, 0xff9850, 0xf281ed];
    const alloy = new T.Color();
    const heat = { value: 0 },
      charge = { value: 0 },
      polish = { value: 0 },
      time = { value: 0 };
    // One small tile of overlapping dry-brush dabs. No texture requests.
    function brush() {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      const b = c.getContext('2d');
      b.fillStyle = '#808080';
      b.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 1500; i++) {
        const x = noise(i * 8.12) * 256,
          y = (i * 149) % 256;
        b.fillStyle = i % 2 ? '#fff2' : '#0002';
        for (let off = -256; off <= 0; off += 256) {
          b.beginPath();
          b.moveTo(x + off, y);
          b.lineTo(x + off + 10, y + noise(i) * 3);
          b.lineTo(x + off + 9 + noise(i * 7) * 40, y - 2);
          b.fill();
        }
      }
      const t = new T.CanvasTexture(c);
      t.wrapS = t.wrapT = T.RepeatWrapping;
      return t;
    }
    const grain = brush();
    // Baked warm furnace light + cool skylight. Only the workpiece has heat and a polished bevel.
    function paint(blade = false) {
      return new T.ShaderMaterial({
        vertexColors: true,
        uniforms: { grain: { value: grain }, heat, charge, polish, alloy: { value: alloy } },
        defines: blade ? { WORKPIECE: 1 } : {},
        vertexShader: `
          uniform vec3 alloy;
          uniform float charge, heat, polish;
          varying vec3 dye;
          varying vec2 stroke;
          void main(){
            vec3 p = (modelMatrix*vec4(position,1.)).xyz;
            vec3 n = normalize(normalMatrix*normal);
            vec4 eye = modelViewMatrix*vec4(position,1.);
            float side = dot(n,vec3(-.5,.6,.59));
            float light = .59 + .18*smoothstep(-.48,-.16,side) + .28*smoothstep(.06,.25,side);
            vec3 tone = light*color + vec3(.08,.10,.18)*(1.-light);
            float fire = 1./(1.+dot(p-vec3(-1.79,.05,-.56),p-vec3(-1.79,.05,-.56))*1.5);
            tone+=vec3(.47,.153,.021)*fire*(1.+.3*side);
            tone*=1.-.38*smoothstep(.82,2.1,length(p.xz));
            stroke=vec2(position.x+.36*position.z,position.z-position.y*.84);
            #ifdef WORKPIECE
            float edge = 1.-abs(normal.y);
            float gleam = .5+.5*sin(p.x*5.5+p.z*4.);
            vec3 metal = mix(vec3(.25,.31,.39),alloy,.28+charge*.32);
            metal = mix(metal,vec3(.94,.99,1.),smoothstep(.08,.45,edge)*(.73+.24*polish));
            metal *= light+.16*gleam;
            vec3 temper=mix(vec3(.84,.18,.065),vec3(1.,.53,.04),smoothstep(.27,.73,heat));
            temper=mix(temper,vec3(1.,.93,.40),smoothstep(.77,1.,heat));
            tone=mix(metal,temper*(.77+.47*edge),smoothstep(0.,.8,heat)*(.85+.15*gleam));
            tone+=alloy*charge*(.2+.10*gleam);
            #endif
            dye=tone;
            gl_Position=projectionMatrix*eye;
          }`,
        fragmentShader: `
          uniform sampler2D grain;
          #ifdef WORKPIECE
            uniform vec3 alloy;
            uniform float charge, heat, polish;
          #endif
          varying vec3 dye;
          varying vec2 stroke;
          void main(){
            float mark=texture2D(grain,stroke*vec2(.82,2.65)).r;
            vec3 rgb=dye*(.77+.46*mark);
            #ifdef WORKPIECE
              // Glazed facets and temper bands follow the exposed edge. The
              // inset lozenges light up with confirmed server quality only.
              float z=stroke.y+.024;
              float x=stroke.x-z*.36;
              vec2 p=vec2(x,z-.868);
              float r=length(p);
              float flash=pow(max(0.,cos(9.*(x-.67*z))),9.);
              float band=smoothstep(.85,1.17,r);
              rgb*=.74+.26*band;
              rgb+=vec3(.13,.15,.14)*flash;
              if(polish>0.){
                rgb=mix(rgb,vec3(1.,.68,.17),.82*heat*band);
                float highlight=smoothstep(1.145,1.187,r);
                rgb+=mix(vec3(.53,.60,.61),vec3(.55,.4,.12),heat)*highlight;
                float line=1.-smoothstep(.004,.009,abs(r-1.067));
                float crest=abs(x)+abs(z+.068);
                float gems=abs(abs(x)-.21)+abs(z+.05);
                float border=max(1.-smoothstep(.004,.010,abs(crest-.108)),1.-smoothstep(.003,.007,abs(gems-.049)));
                float centre=1.-smoothstep(.046,.060,crest);
                vec3 gold=vec3(1.,.77,.38);
                rgb=mix(rgb,gold,max(line,border)*smoothstep(.0,.18,charge));
                rgb=mix(rgb,mix(alloy,vec3(1.),.6),centre*smoothstep(.15,.38,charge));
              }
            #endif
            gl_FragColor=vec4(rgb,1.);
          }`,
      });
    }
    const mat = paint(),
      steel = paint(true);
    // Static details on each moving part are flattened into one draw call.
    function batch(parent, draw, material = mat) {
      const vertices = [],
        normals = [],
        colors = [];
      const v = new T.Vector3(),
        col = new T.Color();
      function add(geom, c, x, y, z, rx = 0, ry = 0, rz = 0) {
        col.set(c);
        geom.rotateX(rx);
        geom.rotateY(ry);
        geom.rotateZ(rz);
        geom.translate(x, y, z);
        const { position, normal } = geom.attributes;
        for (let i = 0; i < (geom.index || position).count; i++) {
          const k = geom.index ? geom.index.getX(i) : i;
          v.fromBufferAttribute(position, k);
          vertices.push(v.x, v.y, v.z);
          v.fromBufferAttribute(normal, k);
          normals.push(v.x, v.y, v.z);
          colors.push(col.r, col.g, col.b);
        }
        geom.dispose();
      }
      function box(c, x, y, z, w, h, d, ...angles) {
        add(new T.BoxGeometry(w, h, d), c, x, y, z, ...angles);
      }
      function drum(c, x, y, z, r, h, n = 12, ...angles) {
        add(new T.CylinderGeometry(r, r, h, n), c, x, y, z, ...angles);
      }
      // Chamfered rectangular prism, with a distinct shoulder catching the firelight.
      function slab(c, x, y, z, w, h, d, b = 0.026) {
        const a = w / 2 - b,
          r = d / 2 - b;
        const shape = new T.Shape();
        shape.moveTo(-a + b, -r);
        for (const [u, v] of [
          [a - b, -r],
          [a, -r + b],
          [a, r - b],
          [a - b, r],
          [-a + b, r],
          [-a, r - b],
          [-a, -r + b],
        ])
          shape.lineTo(u, v);
        shape.closePath();
        add(
          new T.ExtrudeGeometry(shape, { depth: h - b * 2, bevelSize: b, bevelThickness: b, bevelSegments: 1 }),
          c,
          x,
          y - h / 2 + b,
          z,
          -Math.PI / 2,
        );
      }
      draw(box, drum, slab, add);
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
      geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
      geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
      const m = new T.Mesh(geo, material);
      parent.add(m);
      return m;
    }
    // Bench, joinery, hearth, bundled rods, leather apron and spare bronze nails.
    batch(scene, (box, drum, slab, add) => {
      for (let i = -9; i <= 9; i++) {
        const x = i * 0.362;
        slab(i % 2 ? oak : ink, x, -0.81, 0, 0.36, 0.22, 6, 0.018);
        for (let k = 0; k < 7; k++)
          box(
            0x34202a,
            x - 0.14 + 0.28 * noise(i * 7 + k),
            -0.699,
            noise(i * 11 + k) * 3 - 1.5,
            0.007,
            0.002,
            0.24 + 0.45 * noise(i * 9 + k),
          );
      }
      for (let i = -2; i < 3; i++)
        for (let j = 0; j < 5; j++)
          slab(
            (j + i) % 2 ? 0x343342 : 0x3e3b49,
            i * 1.31 + (j % 2) * 0.5,
            -0.55 + j * 0.36,
            -1.65,
            1.3,
            0.36,
            0.43,
            0.032,
          );
      for (const x of [-2.12, -1.4, 1.64]) {
        box(oak, x, 0.06, -1.285, 0.17, 1.85, 0.18);
        for (const y of [-0.4, 0.45]) {
          box(ink, x, y, -1.285, 0.185, 0.14, 0.2);
          drum(copper, x, y, -1.175, 0.031, 0.04, 6, Math.PI / 2);
        }
      }
      for (let i = 0; i < 8; i++)
        drum(i % 2 ? iron : ink, 1.4 + i * 0.077, -0.48, -0.8 + (i % 3) * 0.18, 0.06, 1.32, 7, Math.PI / 2, -0.27);
      for (const x of [1.56, 1.97]) box(copper, x, -0.43, -0.73, 0.049, 0.08, 0.77, 0, -0.27);
      for (let k = 0; k < 16; k++) {
        const x = 1.5 + 0.57 * noise(k + 17),
          z = 0.28 + noise(k * 19) * 0.56;
        drum(k % 2 ? ink : copper, x, -0.669, z, 0.053, 0.08, 7);
        drum(gold, x, -0.621, z, 0.028, 0.024, 6);
      }
      drum(ink, -1.82, -0.44, -0.61, 0.46, 0.48, 14);
      drum(copper, -1.82, -0.26, -0.61, 0.47, 0.077, 14);
      for (let i = 0; i < 32; i++) {
        const a = i * 2.4,
          r = Math.sqrt(i / 32) * 0.35;
        add(
          new T.OctahedronGeometry(0.11),
          [0xf94c20, 0xffc052, 0x542e36, 0x931f0e][i % 4],
          -1.82 + r * Math.cos(a),
          -0.19 + noise(i) * 0.085,
          -0.61 + r * Math.sin(a),
          i * 3,
          i,
        );
      }
      for (let i = 0; i < 7; i++) {
        const x = -1.92 + 0.13 * i;
        box(i % 2 ? copper : iron, x, -0.61, 0.61, 0.1, 0.16, 0.82, 0, -0.21);
        box(ink, x - 0.068, -0.6, 0.91, 0.11, 0.17, 0.13, 0, -0.21);
      }
    });
    const anvil = batch(scene, (box, drum, slab, add) => {
      slab(0x302d35, 0, -0.64, 0, 1.56, 0.16, 1.23);
      slab(iron, 0, -0.53, 0, 1.34, 0.13, 1.09);
      slab(0x333547, 0, -0.38, 0, 1.09, 0.29, 0.84);
      slab(copper, 0, -0.38, 0, 1.13, 0.073, 0.88, 0.016);
      slab(ink, 0, -0.247, 0, 1.78, 0.14, 0.97);
      slab(iron, 0, -0.165, 0, 1.9, 0.18, 1.05);
      slab(0x727681, 0, -0.089, 0, 1.93, 0.064, 1.065, 0.015);
      add(new T.CylinderGeometry(0.026, 0.205, 0.66, 8), iron, -1.21, -0.23, 0, 0, 0, Math.PI / 2);
      slab(0x434655, 1.07, -0.15, 0.04, 0.39, 0.17, 0.7);
      slab(ink, 1.09, -0.058, 0.07, 0.116, 0.019, 0.116, 0.005);
      for (const x of [-0.81, -0.7, 0.7, 0.81]) drum(copper, x, -0.163, 0.537, 0.03, 0.03, 6, Math.PI / 2);
      for (let i = -1; i <= 1; i++)
        box(
          i ? copper : gold,
          i * 0.139,
          -0.164,
          0.537,
          i ? 0.048 : 0.082,
          i ? 0.048 : 0.082,
          0.022,
          0,
          0,
          Math.PI / 4,
        );
    });
    const blank = batch(scene, (_b, _d, slab) => slab(iron, 0, -0.028, 0, 2.53, 0.095, 1.22, 0.021), steel);
    const clamps = batch(scene, (box, drum, slab) => {
      for (const side of [-1, 1]) {
        const x = side * 1.22;
        slab(ink, x, -0.11, 0, 0.16, 0.27, 0.34);
        box(copper, x, 0.026, 0, 0.19, 0.039, 0.18);
        drum(gold, x, 0.058, 0, 0.052, 0.043, 6);
        box(ink, x, 0.081, 0, 0.067, 0.005, 0.014, 0, 0.5);
      }
    });
    const grinder = new T.Group();
    scene.add(grinder);
    const wheel = batch(grinder, (box, drum) => {
      const hub = (c, r, h, z, n = 24) => drum(c, 0, 0, z, r, h, n, Math.PI / 2);
      hub(0x7d7d82, 0.265, 0.094, 0, 36);
      hub(0x484959, 0.248, 0.104, 0, 36);
      hub(0x303445, 0.221, 0.11, 0, 36);
      hub(0x83604c, 0.16, 0.124, 0);
      hub(gold, 0.141, 0.146, 0);
      hub(ink, 0.115, 0.17, 0);
      hub(copper, 0.075, 0.2, 0, 8);
      hub(gold, 0.043, 0.224, 0, 6);
      for (let i = 0; i < 12; i++) {
        const a = (i * TAU) / 12;
        box(iron, 0.19 * Math.cos(a), 0.19 * Math.sin(a), 0.056, 0.043, 0.014, 0.004, 0, 0, a + 0.4);
      }
    });
    batch(grinder, (box, drum, slab) => {
      slab(ink, 0, 0, -0.175, 0.21, 0.19, 0.24, 0.03);
      drum(copper, 0, 0, -0.26, 0.154, 0.11, 12, Math.PI / 2);
      drum(ink, 0, 0.12, -0.29, 0.086, 0.33);
      drum(gold, 0, 0.2, -0.29, 0.101, 0.035);
      drum(oak, 0, 0.28, -0.79, 0.068, 1.08, 10, Math.PI / 2);
      drum(strap, 0, 0.28, -0.765, 0.08, 0.48, 10, Math.PI / 2);
      for (const z of [-0.56, -0.96]) drum(copper, 0, 0.28, z, 0.089, 0.032, 10, Math.PI / 2);
    });
    const hammer = batch(scene, (box, drum, slab) => {
      // Local origin is the striking face.
      drum(oak, 1.1, 0.238, 0, 0.055, 2.2, 10, 0, 0, Math.PI / 2);
      drum(strap, 0.95, 0.238, 0, 0.066, 0.54, 10, 0, 0, Math.PI / 2);
      for (let i = 0; i < 10; i++)
        drum(
          i === 0 || i === 9 ? gold : ink,
          0.695 + i * 0.057,
          0.238,
          0,
          0.07,
          0.019,
          10,
          0,
          0,
          Math.PI / 2 + 0.1,
        );
      slab(iron, 0, 0.227, 0, 0.271, 0.445, 0.244, 0.028);
      slab(0x9fa4a9, 0, 0.048, 0, 0.326, 0.093, 0.307, 0.021);
      slab(0x757983, 0, 0.395, 0, 0.275, 0.132, 0.246, 0.018);
      slab(ink, 0, 0.229, 0, 0.322, 0.194, 0.28, 0.019);
      for (const y of [0.145, 0.32]) slab(copper, 0, y, 0, 0.34, 0.042, 0.29, 0.01);
      box(gold, 0, 0.23, 0.145, 0.102, 0.102, 0.011, 0, 0, Math.PI / 4);
      box(strap, 0, 0.23, 0.153, 0.063, 0.063, 0.009, 0, 0, Math.PI / 4);
      drum(copper, 0.256, 0.23, 0, 0.087, 0.16, 10, 0, 0, Math.PI / 2);
    });
    const trough = batch(scene, (box, drum, slab) => {
      for (let i = 0; i < 32; i++) {
        const a = (i * TAU) / 32,
          x = 1.23 * Math.sin(a),
          z = 0.71 * Math.cos(a);
        const angle = Math.atan2(0.71 * Math.sin(a), 1.23 * Math.cos(a));
        const w = Math.hypot(0.71 * Math.sin(a), 1.23 * Math.cos(a)) * 0.203;
        box(i % 2 ? oak : 0x824a38, x, -0.37, z, w, 0.69, 0.087, 0, angle);
        for (const y of [-0.16, -0.6]) {
          box(ink, x, y, z, w + 0.009, 0.084, 0.123, 0, angle);
          box(copper, x, y + 0.033, z, w + 0.009, 0.013, 0.13, 0, angle);
          drum(
            gold,
            x + Math.sin(angle) * 0.069,
            y,
            z + Math.cos(angle) * 0.069,
            0.024,
            0.026,
            6,
            Math.PI / 2,
            angle,
          );
        }
        box(copper, x, -0.045, z, w, 0.043, 0.115, 0, angle);
      }
    });
    const liquid = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time, grain: { value: grain } },
      vertexShader: `varying vec2 pos;
        void main(){
          pos=position.xy;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `varying vec2 pos;uniform float time;uniform sampler2D grain;
        void main(){
          float r=length(pos),w=texture2D(grain,pos*vec2(.55,2.)+time*.02).r;
          float ring=sin(44.*r-time*5.+(w-.5)*3.);
          vec3 hue=mix(vec3(.07,.19,.30), vec3(.17,.66,.69), 1.-r);
          hue+=vec3(.15,.29,.28)*smoothstep(.85,.98,ring);
          hue+=vec3(.5,.7,.6)*smoothstep(.73,.84,w);
          gl_FragColor=vec4(hue,.62+.32*r);
        }`,
    });
    const water = new T.Mesh(new T.CircleGeometry(1, 48), liquid);
    water.rotation.x = -Math.PI / 2;
    water.scale.set(1.21, 0.695, 1);
    water.position.y = -0.105;
    scene.add(water);
    const tongs = batch(scene, (box, drum) => {
      for (const side of [-1, 1]) {
        box(iron, 1.085, side * 0.091, 0.02, 0.73, 0.056, 0.097, 0, 0, -side * 0.178);
        box(iron, 0.735, side * 0.069 - 0.018, 0.02, 0.18, 0.039, 0.115);
        box(ink, 1.944, side * 0.079, 0.02, 1.07, 0.062, 0.102, 0, 0, side * 0.116);
      }
      drum(copper, 1.431, 0.012, 0.02, 0.111, 0.125, 10, Math.PI / 2);
      drum(gold, 1.431, 0.012, 0.02, 0.052, 0.153, 6, Math.PI / 2);
    });
    // Rebuild once after cutting, keeping the player's deviations. Avoid duplicate
    // path corners and taper the bevel near the two thin tips.
    let blade,
      contour = profile,
      nextPoint = 0;
    const deviations = new Float32Array(profile.length);
    function rebuild() {
      if (blade) {
        scene.remove(blade);
        blade.geometry.dispose();
      }
      contour = profile.map((p, i) => {
        const dev =
          Math.min(0.054, Math.max(-0.068, deviations[i])) *
          Math.min(1, i / 4, (profile.length - 1 - i) / 4, Math.abs(i - 40) / 3);
        return { ...p, x: p.x + p.nx * dev, y: p.y + p.ny * dev };
      });
      const path = new T.Shape();
      for (let i = 0; i < contour.length - 1; i++) {
        const p = contour[i];
        // The guide doubles back between the right tip and inner arc.
        // Connect those corners directly for a simple extrudable polygon.
        if (i > 40 && i < 56) continue;
        if (i) path.lineTo(X(p.x), -Z(p.y));
        else path.moveTo(X(p.x), -Z(p.y));
      }
      path.closePath();
      blade = batch(
        scene,
        (_b, _d, _s, add) => {
          add(
            new T.ExtrudeGeometry(path, {
              depth: 0.034,
              bevelSegments: 1,
              bevelSize: 0.024,
              bevelThickness: 0.025,
            }),
            0xffffff,
            0,
            -0.032,
            0,
            -Math.PI / 2,
          );
        },
        steel,
      );
    }
    const shards = new T.InstancedMesh(new T.OctahedronGeometry(1), new T.MeshBasicMaterial(), 24);
    const obj = new T.Object3D();
    for (let i = 0; i < 24; i++) shards.setColorAt(i, new T.Color([0xff932e, 0xffdb79, 0x8b5446, 0x432d34][i % 4]));
    shards.frustumCulled = false;
    scene.add(shards);
    const point = new T.Vector3(),
      rim = new T.Vector3();
    let W, H, U, shade;
    function project(x, y, z) {
      point.set(x, y, z).project(camera);
      return [((1 + point.x) * W) / 2, ((1 - point.y) * H) / 2];
    }
    function screen(p) {
      return project(X(p.x), 0.027, Z(p.y));
    }
    function size(step) {
      const width = cv.clientWidth || innerWidth, height = cv.clientHeight || innerHeight;
      const scale = Math.min(1, 1920 / width, 1080 / height);
      W = cv.width = Math.round(width * scale);
      H = cv.height = Math.round(height * scale);
      U = Math.min(H / 720, W / 960);
      if (!shared) preview.setSize(W, H, false);
      const half = Math.max(1.27, (1.54 * H) / W);
      camera.top = half;
      camera.bottom = -half;
      camera.left = (-half * W) / H;
      camera.right = -camera.left;
      camera.updateProjectionMatrix();
      const pitch = step === 'hammer' ? 0.64 : step === 'quench' ? 0.61 : 0.93;
      camera.position.set(1, 6 * Math.sin(pitch), 6 * Math.cos(pitch));
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      shade = g.createLinearGradient(0, 0, 0, H);
      for (const [p, a] of [
        [0, 0.95],
        [0.16, 0.64],
        [0.36, 0],
        [0.63, 0],
        [0.83, 0.59],
        [1, 0.97],
      ])
        shade.addColorStop(p, 'rgba(11,13,24,' + a + ')');
    }
    let swing = Infinity,
      submerged = 0,
      contact,
      impact,
      cracks;
    function begin(st, previous) {
      const step = st.step;
      shared = art.workbench?.(render) === true;
      if (!shared && !preview) preview = new T.WebGLRenderer({ antialias: false });
      size(step);
      if (!previous || step === 'cut') {
        deviations.fill(0);
        nextPoint = 0;
        if (step !== 'cut' && st.info.trace) {
          deviations.set(st.info.trace.back, 0);
          deviations.set(st.info.trace.edge.slice().reverse(), 56);
          nextPoint = profile.length;
        }
      }
      if (!blade || !previous || previous.step === 'cut') rebuild();
      // The game sends full material data in the ledger, not the step event.
      const forging = root.__game?.me?.forge;
      quality = st.info.q ?? forging?.q ?? 0;
      alloy.set(colors[st.info.tier ?? forging?.mat] ?? colors[0]);
      anvil.visible = step !== 'quench';
      clamps.visible = blank.visible = step === 'cut';
      blade.visible = !blank.visible;
      grinder.visible = step === 'cut' || step === 'edge';
      hammer.visible = step === 'hammer';
      trough.visible = water.visible = tongs.visible = step === 'quench';
      shards.visible = false;
      swing = Infinity;
      submerged = 0;
      impact = 0;
      cracks = [];
      blade.position.set(0, 0, 0);
      blade.rotation.set(0, 0, 0);
    }
    function render(renderer) {
      renderer.render(scene, camera);
    }
    function update(st, dt, down) {
      const cut = st.step === 'cut',
        edge = st.step === 'edge';
      time.value = st.t;
      charge.value = cut || edge ? 0 : Math.min(0.95, (st.q ?? quality) * 0.126) + 0.4 * (st.glow || 0);
      heat.value = edge ? saturate(st.heat) : 0;
      polish.value = cut ? 0 : 1;
      impact = 0;
      if (cut || edge) {
        const p = at((cut ? saturate(st.t / st.dur) : 0.02 + 0.42 * st.pos) * profile.L);
        if (cut) {
          // Sample displacement by arc length, independent of display FPS.
          while (nextPoint < profile.length && profile[nextPoint].s <= (st.t / st.dur) * profile.L)
            deviations[nextPoint++] = st.dev;
          p.x += p.nx * st.dev;
          p.y += p.ny * st.dev;
        } else {
          const k = Math.min(40, Math.round(st.pos * 40));
          p.x = contour[k].x;
          p.y = contour[k].y;
          if (st.cracks > cracks.length) cracks.push(p);
        }
        contact = screen(p);
        grinder.position.set(X(p.x), 0.291 + (edge ? 0.075 * (1 - st.press) : 0), Z(p.y));
        grinder.rotation.y = cut ? Math.atan2(p.nx, -p.ny) * 0.22 : -0.28;
        grinder.rotation.z = edge ? -0.11 : 0;
        wheel.rotation.z = st.t * (cut ? 12 : 8);
        impact = cut ? !st.done : st.press > 0.1;
      }
      if (st.step === 'hammer') {
        swing += dt;
        const up = swing < 0.18 ? 1 - (swing / 0.18) ** 2 : saturate((swing - 0.22) / 0.38);
        hammer.position.set(0.28 * up, 0.027 + 0.52 * up, -0.043);
        hammer.rotation.z = -up * 0.28;
        hammer.rotation.y = 0.21;
        contact = project(0, 0.027, -0.043);
        impact = swing >= 0.18 && swing < 0.49;
        const age = (st.boom || 0) - 1;
        shards.visible = age >= 0;
        blade.visible = !shards.visible;
        if (shards.visible) {
          for (let i = 0; i < 24; i++) {
            const u = i * 2.4,
              v = age * (1.1 + noise(i) * 2);
            obj.position.set(
              0.22 * Math.cos(i) + v * Math.cos(u),
              age * (2.1 + noise(i * 3) * 1.5) - age * age * 4.8,
              v * Math.sin(u),
            );
            obj.scale.set(0.018 + noise(i * 4) * 0.04, 0.042 + 0.119 * noise(i * 7), 0.028);
            obj.rotation.set(v * 5, u + v * 6, i + v * 2);
            obj.updateMatrix();
            shards.setMatrixAt(i, obj.matrix);
          }
          shards.instanceMatrix.needsUpdate = true;
        }
      }
      if (st.step === 'quench') {
        submerged = saturate(submerged + dt * (down ? 3.8 : -3.8));
        blade.rotation.x = -(1 - submerged) * 0.38 - 0.17;
        blade.rotation.z = -0.14 + 0.22 * submerged;
        blade.position.y = 0.41 - 0.545 * submerged;
        tongs.rotation.copy(blade.rotation);
        tongs.position.copy(blade.position);
        heat.value = 0.85 * (1 - saturate(st.still * 2));
        contact = project(0, -0.105, 0);
      }
    }
    function line(x1, y1, x2, y2, c, w = 1) {
      g.strokeStyle = c;
      g.lineWidth = w * U;
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }
    function ring(x, y, r, c, w = 2) {
      g.strokeStyle = c;
      g.lineWidth = w * U;
      g.beginPath();
      g.arc(x, y, r * U, 0, TAU);
      g.stroke();
    }
    function diamond(x, y, r, c) {
      const d = r * U;
      g.fillStyle = c;
      g.beginPath();
      g.moveTo(x - d, y);
      g.lineTo(x, y - d);
      g.lineTo(x + d, y);
      g.lineTo(x, y + d);
      g.fill();
    }
    function glow(x, y, r, c) {
      const d = r * U;
      const grad = g.createRadialGradient(x, y, 0, x, y, d);
      grad.addColorStop(0, c);
      grad.addColorStop(1, 'transparent');
      g.fillStyle = grad;
      g.fillRect(x - d, y - d, d * 2, d * 2);
    }
    function sparks(x, y, t, explosion) {
      g.save();
      glow(x, y, explosion ? 220 : 84, explosion ? '#ff8521cc' : '#ff771b88');
      glow(x, y, 23, '#fff49c');
      for (let i = 0; i < (explosion ? 62 : 27); i++) {
        const k = explosion ? t * 1.7 : (t * 3.8 + noise(i)) % 1,
          a = i * 2.4;
        const d = (explosion ? 410 : 165) * U * (0.13 + noise(i * 7)) * k;
        const sx = d * Math.cos(a),
          sy = d * Math.sin(a) * 0.64;
        const end = saturate(1 - k) * 0.46;
        g.globalAlpha = saturate(1.3 - k);
        const ax = x + sx,
          ay = y + sy + k * k * 53 * U,
          bx = x + sx * (1 - end),
          by = y + sy * (1 - end) + k * k * 49 * U;
        line(ax, ay, bx, by, '#f55419', 2.6 + (i % 3) * 0.65);
        line(ax, ay, bx, by, i % 3 ? '#ffcf49' : '#ffffd6', 1.5 + (i % 3) * 0.5);
      }
      glow(x, y, 20, '#ffffff');
      g.restore();
    }
    function effects(st) {
      const [x, y] = contact;
      glow(...project(-1.82, 0, -0.61), 317, '#ff711359');
      glow(...project(-1.82, 0, -0.61), 109, '#ff921369');
      if (st.step === 'cut') {
        // Mask the guide under the actual projected rim of the moving wheel.
        grinder.updateMatrixWorld();
        g.save();
        g.beginPath();
        g.rect(0, 0, W, H);
        for (let i = 0; i < 24; i++) {
          const a = (i * TAU) / 24;
          rim.set(0.265 * Math.cos(a), 0.265 * Math.sin(a), 0.046).applyMatrix4(grinder.matrixWorld);
          const xy = project(rim.x, rim.y, rim.z);
          if (!i) g.moveTo(...xy);
          else g.lineTo(...xy);
        }
        g.closePath();
        g.clip('evenodd');
        g.lineWidth = 1.8 * U;
        g.strokeStyle = '#fff9e6';
        g.setLineDash([7 * U, 5 * U]);
        g.beginPath();
        for (const p of profile) g.lineTo(...screen(p));
        g.stroke();
        g.setLineDash([]);
        // Use the exact cut samples for the scar, decimated for a fixed drawing budget.
        const stride = Math.max(1, Math.ceil(st.trail.length / 256));
        let prev;
        for (let i = 0; i < st.trail.length; i += stride) {
          const [u, v, dev] = st.trail[i],
            b = project(X(u), 0.027, Z(v));
          if (prev) {
            line(...prev, ...b, '#351d2a', 6);
            line(...prev, ...b, dev < -0.035 ? '#ff4839' : dev > 0.035 ? '#ff9d34' : '#ffdd92', 2);
          }
          prev = b;
        }
        g.restore();
      }
      if (st.step === 'edge') {
        for (let i = 0; i < 12; i++) {
          const p = contour[Math.round(((i + 0.5) / 12) * 40)];
          const v = st.seg[i];
          const c = v > 1.4 ? '#ff603d' : v >= 1 ? '#fff8e1' : '#dde9ff96';
          if (v > 0) {
            const lo = screen(contour[Math.round((i / 12) * 40)]),
              hi = screen(contour[Math.round(((i + 1) / 12) * 40)]);
            line(...lo, ...hi, c, 5 * saturate(v));
          }
          diamond(...screen(p), 5, c);
        }
        for (const crack of cracks) {
          const [cx, cy] = screen(crack);
          for (let k = 0; k < 4; k++)
            line(
              cx + (k % 2) * 9 * U,
              cy + k * 9 * U,
              cx + ((k + 1) % 2) * 9 * U,
              cy + (k + 1) * 9 * U,
              '#482338',
              2.5,
            );
        }
        ring(x, y, 11 + st.press * 7, '#ffcc68');
      }
      if (st.step === 'hammer' && !st.boom && !st.wait) {
        const near = Math.min(st.phase, 1 - st.phase) < 0.12;
        ring(x, y, 25, '#fff6c999', 1.5);
        // 收攏時機涵蓋週期交界兩側。命中後短暫回彈，避免亮起時光圈突然跳到最遠處。
        const opening = st.phase < 0.12 ? st.phase :
          st.phase < 0.28 ? lerp(0.12, 1, (st.phase - 0.12) / 0.16) : (1 - st.phase) / 0.72;
        if (near) glow(x, y, 58, '#ffda7599');
        ring(x, y, 25 + 133 * opening, near ? '#fff6be' : '#ffedb597', near ? 4 : 2);
        for (const s of [-1, 1]) diamond(x + s * 25 * U, y, 4, '#ffcf78');
      }
      if (st.boom && st.boom < 1.58) sparks(x, y, st.boom - 1, true);
      else if (impact) sparks(x, y, st.t, false);
      if (st.step === 'quench' && submerged > 0.65) {
        for (let i = 0; i < 4; i++) {
          const k = (i * 0.25 + st.t * 1.6) % 1;
          g.beginPath();
          g.ellipse(x, y, 225 * k * U, 67 * k * U, -0.1, 0, TAU);
          g.strokeStyle = 'rgba(157,249,255,' + (1 - k) * 0.53 + ')';
          g.lineWidth = 1.8 * U;
          g.stroke();
        }
        g.save();
        g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 27; i++) {
          const k = (st.t * 0.88 + noise(i)) % 1;
          g.globalAlpha = Math.sin(k * Math.PI) * 0.46;
          glow(
            x + U * (310 * (noise(7 * i) - 0.5) + 24 * Math.sin(k * 6 + i)),
            y - U * k * 174,
            42 + 58 * k,
            '#d2edff',
          );
        }
        g.restore();
      }
    }
    const steps = {
      cut: [0, '切割輪廓', '左右微傾，讓菱形保持在中央'],
      edge: [1, '開刃研磨', '向前壓，左右掃過刀刃，抬起散熱'],
      hammer: [2, '錘擊附魔', '光圈合攏時小幅揮動，或直接淬火'],
      quench: [3, '淬火定型', '手機頂端朝下，拿穩一秒'],
    };
    const hints = {
      touch: ['左右拖曳，讓菱形保持在中央', '按住左右拖曳磨刃，放開降溫', '光圈合攏時輕點，或直接淬火', '按住畫面一秒淬火'],
      pc: ['微移滑鼠或輕點 A / D，讓菱形保持在中央', '按住左鍵或 W，左右掃過刀刃，放開散熱', '光圈合攏時點擊或按空白鍵，也可直接淬火', '按住滑鼠或空白鍵一秒，讓刀身入水'],
      stick: ['左右輕推搖桿，讓菱形保持在中央', '搖桿向上推，左右掃過刀刃，放開散熱', '光圈合攏時按錘擊，也可直接淬火', '按住入水一秒，讓刀身冷卻'],
    };
    function text(s, x, y, px, color, align = 'center', strong = false) {
      g.font =
        (strong ? '700 ' : '500 ') +
        Math.max(px * U, Math.min(12, W * 0.032)) +
        'px ' +
        (strong ? '"Noto Serif CJK TC", serif' : 'system-ui,sans-serif');
      g.textAlign = align;
      g.fillStyle = color;
      g.fillText(s, x, y, Math.min(W * 0.94, 780 * U));
    }
    function meter(y, label, v, fill, percent = true) {
      const w = Math.min(W * 0.61, 490 * U),
        x = (W - w) / 2;
      text(label, x, y - 13 * U, 17, '#fff1cc', 'left');
      if (percent) text(Math.round(v * 100) + '%', x + w, y - 13 * U, 18, fill, 'right');
      line(x, y, x + w, y, '#d6dce84d', 6);
      line(x, y, x + w * saturate(v), y, fill, 6);
      for (const k of [0, 1]) diamond(x + w * k, y, 5, '#ffe5ae');
    }
    // 進度和下一個操作留在工具下方，玩家不必在砂輪和側欄之間來回找數字。
    function cutGuide(st, y, cold) {
      const offset = st.dev / 0.09;
      const span = U * 245, center = W / 2;
      const correct = Math.abs(st.dev) < 0.014;
      const label = correct ? '沿線切割' : offset > 0 ? '←  往左微調' : '往右微調  →';
      const color = correct ? cold : st.dev < -0.035 ? '#ff835f' : '#ffdc94';
      text(label, center, y - 19 * U, 19, color, 'center', true);
      line(center - span, y, center + span, y, '#b4ac9980', 5);
      const good = span * (0.014 / 0.09);
      line(center - good, y, center + good, y, cold, 7);
      for (const sign of [-1, 1]) {
        const x = center + sign * good;
        line(x, y - U * 8, x, y + U * 8, cold, 2);
      }
      diamond(center + span * offset, y, 13, '#1b1b25');
      diamond(center + span * offset, y, 9, color);
    }
    function edgeGuide(st, y, cold) {
      const w = 490 * U, x = (W - w) / 2, dx = w / st.seg.length;
      let cov = 0;
      for (let i = 0; i < st.seg.length; i++) {
        const v = st.seg[i], lo = x + i * dx + 4 * U, hi = x + (i + 1) * dx - 4 * U;
        cov += saturate(v);
        line(lo, y, hi, y, '#d6dce84d', 6);
        if (v > 0) line(lo, y, lo + (hi - lo) * saturate(v), y,
          v > 1.4 ? '#ff8a5a' : v >= 1 ? cold : '#ffdc94', 6);
      }
      diamond(x + st.pos * w, y, 10, '#1b1b25');
      diamond(x + st.pos * w, y, 7, '#fff6de');
      const at = Math.min(11, Math.floor(st.pos * 12));
      const label = st.heat > 0.78 ? '先停一下，等刀刃降溫' :
        st.press <= 0.05 ? '磨亮整排刀刃' : st.seg[at] >= 1 ? '這段已磨亮，換一段' : '均勻掃過刀刃';
      text(label, x, y - 16 * U, 17, '#fff1cc', 'left');
      text(Math.round(cov * 100 / 12) + '%', x + w, y - 16 * U, 18, cold, 'right');
    }
    function hud(st, wobble, down) {
      const [idx, title, gyroTip] = steps[st.step];
      const tip = hints[document.body.dataset.controls]?.[idx] || gyroTip;
      const center = W * 0.5,
        gold = '#ffdc94',
        cold = dusk ? '#a4d7ff' : '#9deacf';
      g.fillStyle = shade;
      g.fillRect(0, 0, W, H);
      const top = H * 0.065;
      for (const s of [-1, 1]) line(center + s * 57 * U, top, center + s * 133 * U, top, '#dab875aa');
      for (let k = 0; k < 4; k++) {
        const x = center + (k - 1.5) * 24 * U;
        diamond(x, top, k === idx ? 8 : 4, k <= idx ? gold : '#b7b2ae88');
        if (k === idx) diamond(x, top, 4, ink === 0x1b2139 ? '#84609d' : '#a33a23');
      }
      text(
        st.boom ? '鍛造失敗' : title + (idx === 2 ? '  +' + st.q : ''),
        center,
        top + 50 * U,
        35,
        st.boom ? '#ff9f69' : '#fff2c7',
        'center',
        true,
      );
      text(st.boom ? '鋼胚碎裂' : st.wait ? '等待錘擊結果…' : tip, center, top + 82 * U, 18, '#fff0d6');
      const y = H - 47 * U;
      if (idx < 2) {
        const left = Math.max(0, st.dur - st.t);
        const x = W - 57 * U, cy = top + 18 * U;
        ring(x, cy, 28, '#ffffff33', 3);
        g.beginPath();
        g.arc(x, cy, 28 * U, -TAU / 4, TAU * (left / st.dur - 0.25));
        g.strokeStyle = left > 1.5 ? gold : '#ff936a';
        g.stroke();
        text(Math.ceil(left) + 's', x, cy + 7 * U, 19, '#fff7de', 'center', true);
      }
      if (idx === 0) {
        cutGuide(st, y - 57 * U, cold);
        meter(
          y,
          st.notch > 0.25 ? '留下缺口，繼續沿線切割' : '切割精準度',
          st.n ? saturate(1 - st.devSum / st.n / 0.07) : 1,
          gold,
        );
      }
      if (idx === 1) {
        edgeGuide(st, y - 54 * U, cold);
        const stop = document.body.dataset.controls === 'gyro' ? '抬起散熱' : '放開散熱';
        meter(
          y,
          (st.heat > 0.78 ? stop : '刃口溫度') + (st.cracks ? '　裂痕 ' + st.cracks : ''),
          st.heat,
          st.heat > 0.78 ? '#ff7040' : '#ffb45c',
          false,
        );
      }
      if (idx === 2 && !st.boom) {
        if (st.fail != null)
          text(
            '下一錘爆炸機率約 ' +
              Math.round(st.fail * 100) +
              '%' +
              (st.cost ? '　消耗 ' + st.cost.gold + ' 金幣與 ' + st.cost.ore + ' 顆礦' : ''),
            center,
            y,
            19,
            gold,
          );
        if (st.glow > 0 && st.attr) {
          const hit = st.lastPrec > 0.8 ? '精準一擊' : '錘擊成功';
          text(hit + '　' + st.attr + ' +1', center, y - 38 * U, 24, cold, 'center', true);
        } else if (!st.wait) {
          const near = Math.min(st.phase, 1 - st.phase) < 0.12;
          text(near ? '現在錘擊' : '等待光圈合攏', center, y - 38 * U, 22,
            near ? '#fff2a0' : '#d5d5d5', 'center', true);
        }
      }
      if (idx === 3) meter(y, down ? (wobble < 0.06 ? '保持穩定' : '刀刃入水') : '等待入水', saturate(st.still), cold);
    }
    function frame(st, dt, rel, wobble) {
      const width = cv.clientWidth || innerWidth, height = cv.clientHeight || innerHeight;
      const scale = Math.min(1, 1920 / width, 1080 / height);
      if (W !== Math.round(width * scale) || H !== Math.round(height * scale)) size(st.step);
      const down = rel.pitch < -0.9 || Math.abs(rel.roll) > 2.2;
      update(st, dt, down);
      g.clearRect(0, 0, W, H);
      // make(canvas) can also run in isolation, without the main WebGL renderer.
      if (!shared) {
        render(preview);
        g.drawImage(preview.domElement, 0, 0, W, H);
      }
      g.lineCap = 'round';
      g.lineJoin = 'round';
      effects(st);
      hud(st, wobble, down);
    }
    return {
      begin,
      frame,
      // The upper arc is traced left-to-right, the inside edge in reverse.
      // A fresh cut or a resumed workpiece uses its own two saved arcs.
      get trace() {
        if (nextPoint < profile.length) return null;
        return { back: deviations.slice(0, 41), edge: deviations.slice(56, 87).reverse() };
      },
      hit() {
        swing = 0;
      },
    };
  }
  root.ForgeScene = { make, PROFILE };
})(typeof self !== 'undefined' ? self : this);
