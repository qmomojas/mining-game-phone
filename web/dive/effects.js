// 所有距離以一格為單位，碰撞與掉落由呼叫端決定。
const TAU = Math.PI * 2;
const colors = {
  rock:   ['#31445d', '#839bb4', '#dae8ed'],
  hard:   ['#182431', '#566176', '#b0bfd4'],
  jade:   ['#047879', '#1fe6bd', '#c7fff0'],
  amber:  ['#be5818', '#ffae27', '#fff4ad'],
  violet: ['#5e399d', '#bf7eff', '#fae5ff'],
  barrel: ['#98291d', '#ff6124', '#ffd56a'],
  fuel:   ['#bc441a', '#ff8b2b', '#ffe38d'],
  core:   ['#df790e', '#ffe269', '#fffde3'],
};

function star(c, r, eight) {
  c.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = i * TAU / 16;
    const d = r * (i % 2 ? .135 : i % 4 ? (eight ? .56 : .18) : 1);
    c.lineTo(d * Math.cos(a), d * Math.sin(a));
  }
  c.fill();
}

// 一筆削尖的火花，(dx, dy) 為飛行方向向量。
function streak(c, x, y, dx, dy, width, length) {
  c.beginPath();
  c.moveTo(x + dy * width, y - dx * width);
  c.lineTo(x + dx * width * 2, y + dy * width * 2);
  c.lineTo(x - dy * width, y + dx * width);
  c.lineTo(x - dx * length, y - dy * length);
  c.fill();
}

function shard(c, x, y, r, angle, [shadow, face, light]) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(r, r);
  c.fillStyle = shadow;
  c.beginPath();
  c.moveTo(-.68, -.2); c.lineTo(.1, -1.1); c.lineTo(.69, .1); c.lineTo(-.06, 1);
  c.fill();
  c.fillStyle = face;
  c.beginPath();
  c.moveTo(-.68, -.2); c.lineTo(.1, -1.1); c.lineTo(.28, -.04); c.lineTo(-.06, 1);
  c.fill();
  c.fillStyle = light;
  c.beginPath();
  c.moveTo(-.68, -.2); c.lineTo(.1, -1.1); c.lineTo(.28, -.04);
  c.fill();
  c.restore();
}

// 相同顏色共用一張小光暈，避免每顆晶體每幀重算放射漸層。
const glows = new Map();
function halo(c, radius, color) {
  if (!globalThis.OffscreenCanvas) return paintGlow(c, radius, color);
  if (!glows.has(color)) {
    const tile = new OffscreenCanvas(64, 64);
    const light = tile.getContext('2d');
    if (!light) return paintGlow(c, radius, color);
    light.translate(32, 32);
    paintGlow(light, 32, color);
    glows.set(color, tile);
  }
  c.drawImage(glows.get(color), -radius, -radius, radius * 2, radius * 2);
}
function paintGlow(c, radius, color) {
  const glow = c.createRadialGradient(0, 0, 0, 0, 0, radius);
  glow.addColorStop(0, color);
  glow.addColorStop(.38, color + '75');
  glow.addColorStop(1, color + '00');
  c.fillStyle = glow;
  c.fillRect(-radius, -radius, radius * 2, radius * 2);
}

function impact(c, hit, budget) {
  const {age, life, soft, perfect, blast, broken, palette, bits} = hit;
  const t = age / life, fade = 1 - t;
  // 連鎖時從每格末尾減量，不會只剩最後幾格有火花，也不會中途多出碎片。
  bits.length = Math.min(bits.length, budget);
  const compact = bits.length <= 7;
  const zoom = soft ? .48 : blast ? 1.35 : broken ? 1 : .74;
  c.scale(zoom, zoom);
  if (blast) {
    // 爆焰邊緣比中心散得慢。
    c.globalAlpha = fade * fade;
    c.fillStyle = '#f65d1e';
    c.beginPath();
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + bits[0].angle, d = .08 + (.27 + .32 * Math.abs(Math.cos(i))) * t;
      const radius = (.24 + .055 * Math.sin(i * 5)) * (1 - t * .85);
      const x = Math.cos(a) * d, y = Math.sin(a) * d - .38 * t * t;
      c.moveTo(x + radius, y);
      c.arc(x, y, radius, 0, TAU);
    }
    c.fill();
  }
  if (perfect || blast) {
    const r = .22 + .66 * (1 - fade ** 3);
    c.globalAlpha = fade * fade;
    c.strokeStyle = blast ? '#ffb02e' : '#ffe894';
    c.lineWidth = .01 + .038 * fade;
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();
    if (perfect) {
      c.fillStyle = '#fffad6';
      for (let i = 0; i < 4; i++) {
        c.rotate(TAU / 4);
        c.translate(r, 0); star(c, .12 * fade, false); c.translate(-r, 0);
      }
    }
  }
  const flash = Math.max(0, 1 - age / Math.min(life, perfect || blast ? .23 : .145));
  if (flash) {
    c.globalAlpha = flash * .86;
    if (!compact || perfect || blast) halo(c, .48 + .19 * flash, blast ? '#ffb931' : '#ffdc73');
    c.save();
    c.rotate(perfect ? -.12 : -.48);
    if (!compact || perfect || blast) {
      c.fillStyle = '#ffb22f';
      star(c, .24 + .36 * flash, perfect || blast);
    }
    c.fillStyle = '#fffde4';
    c.scale(1, perfect ? 1 : .48);
    star(c, .24 + .44 * flash, perfect || blast);
    c.restore();
  }

  for (const b of bits) {
    const u = t / b.life;
    if (u >= 1) continue;
    const d = .08 + b.speed * u * (2 - u);
    const x = b.dx * d, y = b.dy * d + (b.chip ? .72 : .18) * u * u - .32 * u;
    c.globalAlpha = Math.min(1, (1 - u) * 2);
    if (b.chip) {
      shard(c, x, y, b.width * (1 - u * .5), b.angle + u * b.spin, palette);
    } else {
      const tail = Math.min(.045 + .31 * (1 - u), d);
      c.fillStyle = compact ? '#ffd571' : '#ff8f1e';
      streak(c, x, y, b.dx, b.dy, b.width, tail);
      if (!compact) {
        c.fillStyle = '#fff5ad';
        streak(c, x, y, b.dx, b.dy, b.width * .54, tail * .76);
      }
    }
  }
}

function wave(c, w) {
  const t = w.age / w.life;
  const radius = (w.reach + .35) * (w.soft ? 1 : 1 - (1 - t) ** 3);
  c.globalAlpha = (1 - t) * (w.soft ? .4 : 1);
  for (let i = 0; i < 4; i++) {
    c.rotate(TAU / 4);
    c.fillStyle = '#63f9d87a';
    streak(c, radius, 0, 1, 0, .12, radius);
    c.fillStyle = '#f0ffdf';
    streak(c, radius, 0, 1, 0, .032, radius);
    c.translate(radius, 0);
    star(c, .17, false);
    c.translate(-radius, 0);
  }
}

function collect(c, drop) {
  const {age, life, dx, dy, bowX, bowY, palette, soft, core} = drop;
  const t = age / life;
  const p = soft ? 1 : Math.min(1, t * t * 1.52);
  const bend = p * (1 - p);
  const x = dx * p + bowX * bend, y = dy * p + bowY * bend;
  const fade = Math.min(1, (1 - t) * 5);
  c.globalAlpha = fade * (soft ? 1 : Math.min(1, .24 + t * 6));
  if (!soft && p < 1) {
    const vx = dx + bowX * (1 - 2 * p), vy = dy + bowY * (1 - 2 * p);
    const speed = Math.max(.01, Math.hypot(vx, vy));
    c.fillStyle = palette[1] + 'b7';
    streak(c, x, y, vx / speed, vy / speed, .048, Math.min(.8, speed * p));
  }
  c.translate(x, y);
  halo(c, .32, palette[1]);
  if (core || p === 1) {
    c.fillStyle = '#fff6cb';
    star(c, .23 * fade, true);
  } else {
    shard(c, 0, 0, .17 + .055 * Math.sin(t * TAU), t * 2 - .85, palette);
    c.translate(-.07, -.085);
    c.fillStyle = '#fffceb';
    star(c, .074, false);
  }
}

export function createEffects() {
  const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const hits = [], waves = [], drops = [];
  // 視覺亂數獨立，敲擊次數與粒子數不影響下一批礦石。
  let seed = 971;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function burst(x, y, size, kind, broken, perfect) {
    const soft = motion?.matches, blast = kind === 'barrel' && broken;
    const count = soft ? 3 : blast ? 21 : broken ? 15 : 8;
    const bits = [], phase = random() * TAU;
    for (let i = 0; i < count; i++) {
      const angle = phase + i * 2.4 + random() * .34;
      const chip = i % 3 === 1;
      bits.push({
        dx:Math.cos(angle), dy:Math.sin(angle), angle, chip,
        speed:.38 + random() * (chip ? .49 : .67),
        width:(chip ? .092 : .025) * (.76 + random() * .68),
        spin:(random() - .5) * 9, life:(chip ? .76 : .42) + random() * .24,
      });
    }
    if (hits.length === 24) hits.shift();
    hits.push({x, y, size, age:0, life:soft ? .15 : blast ? .48 : broken ? .4 : .3,
      palette:colors[kind] || colors.rock, bits, broken, perfect, soft, blast});
  }
  function pulse(x, y, size, reach = 1) {
    const soft = motion?.matches;
    if (waves.length === 3) waves.shift();
    waves.push({x, y, size, age:0, life:soft ? .13 : .32, soft, reach});
  }
  function loot(x, y, size, kind, toX, toY) {
    const soft = motion?.matches;
    if (soft) {
      x = toX; y = toY;
      if (drops.some(d => d.x === x && d.y === y)) return;
    }
    if (drops.length === 32) drops.shift();
    drops.push({x, y, size, age:0, life:soft ? .14 : .47 + random() * .12, soft,
      palette:colors[kind] || colors.rock, core:kind === 'core',
      dx:(toX - x) / size, dy:(toY - y) / size,
      bowX:(random() - .5) * 6, bowY:-3.4 - random() * 2.6});
  }
  function draw(ctx, dt = 0) {
    const budget = Math.floor(108 / Math.max(hits.length, 1));
    function layer(list, paint) {
      let n = 0;
      for (const item of list) {
        item.age += dt;
        if (item.age >= item.life) continue;
        list[n++] = item;
        ctx.save();
        ctx.translate(item.x, item.y);
        ctx.scale(item.size, item.size);
        paint(ctx, item, budget);
        ctx.restore();
      }
      list.length = n;
    }
    layer(waves, wave);
    layer(hits, impact);
    layer(drops, collect);
  }
  function clear() { hits.length = waves.length = drops.length = 0; }
  return {burst, pulse, loot, draw, clear, get active() { return !!(hits.length || waves.length || drops.length); }};
}
