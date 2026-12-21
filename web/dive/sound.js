// All pitches are semitones from D4. The same five notes connect the cave,
// the pick's sweet spot and the rising chain of crystals.
const hz = step => 293.665 * 2 ** (step / 12);
const chain = [7, 9, 12, 14, 16, 19, 21, 24];
const call = [[0, 7], [1.5, 9], [2, 14], [3, 12], [5, 4]];
const reply = [[0, 2], [1, 4], [2.5, 7], [4, 0]];
const chords = [
  [-24, -5, 4], [-27, -8, 0], [-19, -3, 2], [-29, -10, 7],
  [-24, -5, 2], [-19, -3, 7], [-27, -8, 4], [-29, -10, 0],
];
const rand = (a, b) => a + Math.random() * (b - a);

function instrument(ctx) {
  function gain(out, value) {
    const node = ctx.createGain();
    node.gain.value = value;
    node.connect(out);
    return node;
  }

  function pan(out, position) {
    if (!ctx.createStereoPanner || !position) return out;
    const node = ctx.createStereoPanner();
    node.pan.value = position;
    node.connect(out);
    return node;
  }

  const main = ctx.createDynamicsCompressor();
  main.threshold.value = -12;
  main.knee.value = 10;
  main.ratio.value = 5;
  main.attack.value = 0.003;
  main.release.value = 0.16;
  main.connect(gain(ctx.destination, 0.76)); // Headroom for a pick and several barrels at once.

  // Dark, unequal reflections give bells space. Keep the attack of the
  // pick dry so a chain can ring without blurring the next strike.
  const cave = gain(main, 1);
  const music = gain(cave, 0.85);
  for (const [time, side] of [[0.139, -0.72], [0.231, 0.72]]) {
    const delay = ctx.createDelay(0.3);
    delay.delayTime.value = time;
    const wall = ctx.createBiquadFilter();
    wall.frequency.value = 2350;
    cave.connect(delay);
    delay.connect(wall);
    wall.connect(gain(delay, 0.33));
    wall.connect(gain(pan(main, side), 0.16));
  }

  // One shared noise buffer. Each stone or breath samples a different slice.
  const air = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 1.25), ctx.sampleRate);
  const samples = air.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  function voice(out, t, level, length, attack) {
    const amp = gain(out, 0);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(level, t + attack);
    amp.gain.exponentialRampToValueAtTime(level * 0.001, t + length);
    return amp;
  }

  function tone(out, t, pitch, level, length, end = pitch, attack = 0.003, type = 'sine') {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(pitch, t);
    if (pitch !== end) osc.frequency.exponentialRampToValueAtTime(end, t + attack);
    osc.connect(voice(out, t, level, length, attack));
    osc.start(t);
    osc.stop(t + length);
  }

  function dust(out, t, band, level, length, end = band, attack = 0.002) {
    const sound = ctx.createBufferSource();
    sound.buffer = air;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(band, t);
    filter.frequency.exponentialRampToValueAtTime(end, t + length * 0.75);
    sound.connect(filter);
    filter.connect(voice(out, t, level, length, attack));
    sound.start(t, rand(0, air.duration - length), length);
  }

  // A soft mallet, a slightly split octave and a short glassy overtone.
  function bell(out, t, step, level, length, side = 0) {
    const f = hz(step), ear = pan(out, side);
    tone(ear, t, f, level, length, f, 0.006);
    tone(ear, t, f * 2.007, level * 0.31, length * 0.55);
    tone(ear, t, f * 3.97, level * 0.13, length * 0.23);
  }

  function pluck(out, t, step, level, length, side) {
    const f = hz(step), ear = pan(out, side);
    tone(ear, t, f * 1.013, level, length, f, 0.009, 'triangle');
    tone(ear, t, f * 2.003, level * 0.42, length * 0.62);
    dust(ear, t, f * 4, level * 0.8, 0.045);
  }

  function ripple(t, notes, gap, level, length = 1.15) {
    notes.forEach((step, i) => bell(cave, t + i * gap, step, level, length, i % 2 ? 0.2 : -0.2));
  }

  // Eight beats to each breath. Schedule against the audio clock one phrase
  // at a time, leaving entire phrases empty between the call and its echoes.
  const beat = 60 / 82;
  let phrase = 0, next = ctx.currentTime + 0.08;
  function score() {
    if (ctx.state !== 'running' || next > ctx.currentTime + 0.75) return;
    const t = Math.max(next, ctx.currentTime + 0.025);
    const bar = phrase % chords.length;
    const [bass, fifth, top] = chords[bar];
    const swell = gain(music, 0);
    swell.gain.setValueAtTime(0, t);
    swell.gain.linearRampToValueAtTime(1, t + 1.3);
    swell.gain.linearRampToValueAtTime(0.58, t + 4.5);
    swell.gain.linearRampToValueAtTime(0, t + 6.7);
    for (const [note, level, side] of [[bass, 0.047, 0], [bass + 12, 0.025, 0], [fifth, 0.019, -0.4], [top, 0.013, 0.4]]) {
      const osc = ctx.createOscillator();
      if (note === bass) osc.type = 'triangle';
      osc.frequency.value = hz(note);
      osc.detune.value = rand(-2.5, 2.5);
      osc.connect(gain(pan(swell, side), level));
      osc.start(t);
      osc.stop(t + 6.7);
    }
    let melody = [];
    if (bar === 0) melody = call;
    if (bar === 2) melody = reply;
    if (bar === 4) melody = Math.random() < 0.5 ? [[0, 7], [1.5, 9], [2, 14], [4, 16], [5, 19]] : call;
    if (bar === 6) melody = [[0, 12], [1, 9], [3, 7], [4.5, 4], [5, 2]];
    if (bar === 7 && Math.random() < 0.6) melody = [[2, -3], [3, 2], [4.5, 0]];
    const lead = bar === 2 || bar === 6 ? pluck : bell;
    for (const [offset, step] of melody) {
      lead(music, t + (offset + 1) * beat, step, rand(0.03, 0.046), rand(1.8, 2.7), rand(-0.36, 0.36));
    }
    if (!melody.length || Math.random() < 0.3) {
      const drop = t + rand(1, 4.9), f = hz(top + 12);
      const drip = pan(music, rand(-0.8, 0.8));
      tone(drip, drop, f * 0.6, 0.026, 0.18, f, 0.027);
      tone(drip, drop + 0.03, f * 2, 0.009, 0.82);
      if (Math.random() < 0.45) tone(drip, drop + 0.27, f, 0.013, 0.19, f * 1.5, 0.022);
    }
    next = t + beat * 8;
    phrase++;
  }

  function thump(t, low, level, length) {
    const body = ctx.createOscillator();
    body.frequency.setValueAtTime(low * 4.4, t);
    body.frequency.exponentialRampToValueAtTime(low * 1.3, t + 0.038);
    body.frequency.exponentialRampToValueAtTime(low, t + length);
    body.connect(voice(main, t, level, length, 0.002));
    body.start(t);
    body.stop(t + length);
  }

  let charge;
  function cancel() {
    if (charge) charge.gain.setTargetAtTime(0, ctx.currentTime, 0.006);
    charge = null;
  }

  function play(name, intensity) {
    const t = ctx.currentTime;
    if (['cancel', 'charge', 'hit', 'perfect', 'clear', 'fail', 'win'].includes(name)) cancel();
    switch (name) {
      case 'start':
        ripple(t, [0, 7, 9, 12], 0.105, 0.084);
        break;
      case 'tap':
        tone(main, t, 490, 0.074, 0.085, 324, 0.009, 'triangle');
        break;
      case 'charge':
        // Pointer-down +130 ms starts the wind-up. The crystal enters at
        // +480 ms, peaks at +650 ms and is silent again by +1200 ms.
        charge = gain(cave, 1);
        dust(charge, t, 320, 0.1, 1.07, 2400, 0.52);
        tone(charge, t, hz(-17), 0.065, 1.07, hz(0), 0.52);
        tone(charge, t + 0.35, hz(7), 0.058, 0.72, hz(7), 0.17);
        bell(charge, t + 0.35, 19, 0.045, 0.63);
        break;
      case 'hit':
      case 'perfect': {
        const perfect = name === 'perfect', power = perfect ? 1.24 : 1;
        thump(t, rand(65, 77), 0.33 * power, 0.29);
        tone(main, t, rand(390, 470), 0.14, 0.17, 148, 0.019, 'triangle');
        dust(main, t, rand(3200, 4600), 0.46 * power, 0.09, 900);
        dust(main, t + 0.009, 680, 0.4 * power, 0.24, 190);
        tone(cave, t, rand(1350, 1490), 0.075, 0.23);
        if (perfect) {
          thump(t + 0.028, 49, 0.23, 0.43);
          ripple(t + 0.018, [0, 7, 12], 0.036, 0.077, 0.72);
        }
        break;
      }
      case 'rock':
        dust(main, t, 490, 0.49, 0.34, 120);
        for (let i = 0; i < 4; i++) {
          dust(pan(cave, rand(-0.6, 0.6)), t + i * rand(0.03, 0.06), rand(850, 2800), 0.21, 0.084);
        }
        break;
      case 'gem': {
        const n = Math.max(1, Math.min(8, Math.round(intensity) || 1));
        bell(cave, t, chain[n - 1], 0.113 - n * 0.004, n === 8 ? 0.82 : 0.35, n % 2 ? -0.23 : 0.23);
        if (n === 8) bell(cave, t, 12, 0.071, 0.9);
        break;
      }
      case 'barrel':
        thump(t, 52, 0.45, 0.77);
        dust(main, t, 3100, 0.65, 0.31, 240);
        dust(cave, t + 0.042, 530, 0.74, 0.96, 120);
        thump(t + 0.14, 65, 0.26, 0.4);
        break;
      case 'fuel':
        tone(cave, t, hz(-12), 0.11, 0.29, hz(0), 0.07);
        ripple(t + 0.09, [4, 9, 16], 0.063, 0.087, 0.55);
        break;
      case 'pulse':
        dust(cave, t, 430, 0.14, 0.92, 3200, 0.22);
        for (const step of [0, 7, 12]) tone(cave, t, hz(step - 12), 0.082, 0.99, hz(step), 0.13);
        break;
      case 'core':
        thump(t, 73, 0.25, 0.63);
        ripple(t, [-5, 2, 7, 12, 16, 19], 0.087, 0.084, 1.45);
        break;
      case 'clear':
        ripple(t, [7, 9, 14, 12], 0.128, 0.095);
        ripple(t + 0.42, [-12, 0, 4], 0.035, 0.079, 1.6);
        break;
      case 'fail':
        ripple(t, [7, 4, 2, -3], 0.19, 0.079, 1.05);
        tone(cave, t + 0.56, hz(-15), 0.096, 1.53, hz(-15), 0.07);
        break;
      case 'buy':
        ripple(t, [9, 16], 0.076, 0.094, 0.61);
        break;
      case 'deny':
        for (const i of [0, 1]) tone(main, t + i * 0.107, 201 - i * 37, 0.11, 0.14, 142 - i * 32, 0.027, 'triangle');
        break;
      case 'win':
        for (const [offset, step] of call) bell(cave, t + 0.17 * offset, step, 0.112, 1.1);
        ripple(t + 0.96, [7, 9, 12, 16, 19, 24], 0.091, 0.083, 1.72);
        ripple(t + 1.43, [-12, -5, 0, 4, 12], 0.045, 0.079, 2.1);
        break;
    }
  }
  return {play, score, cancel};
}

export function createAudio() {
  const page = globalThis.document;
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
  let ctx, synth, clock;
  let enabled = true, activated = false, disposed = false;

  function stop() {
    clearInterval(clock);
    clock = null;
    if (ctx) ctx.close().catch(() => {});
    ctx = synth = null;
  }

  function unlock() {
    if (disposed) return;
    activated = true;
    if (!Context || !enabled || page?.hidden) return;
    try {
      if (!ctx) {
        ctx = new Context({latencyHint: 'interactive'});
        synth = instrument(ctx);
      }
      if (!clock || ctx.state !== 'running') ctx.resume().catch(() => {});
      if (!clock) {
        synth.score();
        clock = setInterval(synth.score, 450);
      }
    } catch {
      // Browser policies and the platform's audio context limit can block audio.
      stop();
    }
  }

  function visibility() {
    if (!page.hidden) {
      if (activated) unlock();
    } else if (ctx) {
      clearInterval(clock);
      clock = null;
      synth.cancel();
      ctx.suspend().catch(() => {});
    }
  }
  page?.addEventListener('visibilitychange', visibility);

  return {
    unlock,
    setEnabled(value) {
      enabled = Boolean(value);
      if (!enabled) stop();
      else if (activated) unlock();
    },
    play(name, intensity = 1) {
      if (synth && !page?.hidden && ctx.state === 'running') synth.play(name, intensity);
    },
    dispose() {
      disposed = true;
      page?.removeEventListener('visibilitychange', visibility);
      stop();
    },
  };
}
