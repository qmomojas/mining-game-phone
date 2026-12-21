// 手機端的「手感」：喇叭打擊聲、震動、麥克風吹氣偵測。
// 聲音全部用 WebAudio 即時合成（沒有音檔），iPhone 要在使用者點擊裡 unlock() 一次才有聲音；
// iPhone 的 Safari 不支援震動，只有聲音；靜音模式下 iPhone 的網頁聲音也會被關掉。
(function (root) {
  let ac = null, master = null, noiseBuf = null;
  function unlock() {
    try {
      if (!ac) { const C = root.AudioContext || root.webkitAudioContext; if (!C) return false; ac = new C(); master = ac.createGain(); master.gain.value = 0.9; master.connect(ac.destination);
        const n = ac.sampleRate; noiseBuf = ac.createBuffer(1, n, n); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; }
      if (ac.state === 'suspended' || ac.state === 'interrupted') ac.resume().catch(() => {});
      // iOS：在點擊裡播一個無聲的音，之後才放得出聲音
      const o = ac.createOscillator(), g = ac.createGain(); g.gain.value = 0.0001; o.connect(g).connect(master); o.start(); o.stop(ac.currentTime + 0.02);
      return true;
    } catch (e) { return false; }
  }
  const log = [];   // 測試用：放過哪些聲音
  function noise(t, dur, f, q, vol, type = 'bandpass') {
    const s = ac.createBufferSource(); s.buffer = noiseBuf; const bq = ac.createBiquadFilter(); bq.type = type; bq.frequency.value = f; bq.Q.value = q;
    const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(bq).connect(g).connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  function tone(t, f, dur, vol, type = 'sine', f2) {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0006, t + dur);
    o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  const SFX = {
    // 劈下去的當下（手機自己判定，不等網路）：石頭悶響＋鎬頭「鏗」
    swing(s = 0.8) { const t = ac.currentTime; noise(t, 0.1 + 0.18 * s, 140 + 80 * s, 0.9, 0.35 + 0.75 * s, 'lowpass'); tone(t, 90 + 50 * s, 0.15 + 0.15 * s, 0.2 + 0.4 * s, 'sine', 40);
      noise(t, 0.04 + 0.04 * s, 2200 + 1200 * s, 1.4, 0.15 + 0.3 * s); tone(t, 1700 + 400 * s + Math.random() * 150, 0.12 + 0.18 * s, 0.08 + 0.2 * s, 'triangle'); tone(t, 2930, 0.08 + 0.08 * s, 0.03 + 0.07 * s, 'sine'); },
    crack(p = 0.5) { const t = ac.currentTime + 0.02; for (let i = 0; i < 3; i++) tone(t + i * 0.028, 2600 + p * 1600 + i * 650, 0.06, 0.06, 'square'); noise(t, 0.08, 3500, 2, 0.12); },
    // 挖到礦：亮晶晶的上行音，越稀有越多音
    ore(kind = 1) { const t = ac.currentTime + 0.03, base = [0, 880, 988, 1175, 1319][kind] || 880; for (let i = 0; i < 2 + kind; i++) tone(t + i * 0.07, base * [1, 1.25, 1.5, 2, 2.5, 3][i], 0.35, 0.16, 'sine'); },
    hard() { const t = ac.currentTime; tone(t, 3300, 0.3, 0.18, 'square', 3100); noise(t, 0.08, 4000, 2, 0.25); },
    rubble() { const t = ac.currentTime; noise(t + 0.02, 0.25, 900, 0.6, 0.25); },
    miss() { const t = ac.currentTime; noise(t, 0.22, 700, 0.7, 0.18); },
    // 靠近礦：蓋格計數器那種輕輕的「滴」
    tick(v = 0.5) { const t = ac.currentTime; tone(t, 2400, 0.03, 0.05 + v * 0.07, 'sine'); },
    clean() { const t = ac.currentTime; for (let i = 0; i < 5; i++) tone(t + i * 0.06, [1319, 1568, 1976, 2637, 3136][i], 0.4, 0.14); },
    whoosh(p) { const t = ac.currentTime; noise(t, 0.12, 500 + p * 1500, 0.8, 0.12); },
  };
  function play(name, ...a) { log.push(name); if (log.length > 50) log.shift(); if (!ac || !SFX[name]) return; try { SFX[name](...a); } catch (e) {} }
  function buzz(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) {} }

  // ---- 吹氣偵測 ----
  // 吹氣進麥克風是又大聲又「像雜訊」的聲音（頻譜很平），講話、唱歌是有音高的（頻譜一根一根）。
  // blowFrame 是純函式：吃一格時域波形和功率頻譜，回傳這一格算不算在吹。
  function blowFrame(td, spec, sampleRate, base) {
    let s = 0; for (let i = 0; i < td.length; i++) s += td[i] * td[i];
    const rms = Math.sqrt(s / td.length), binHz = sampleRate / 2 / spec.length;
    const i0 = Math.max(1, Math.floor(100 / binHz)), i1 = Math.min(spec.length - 1, Math.floor(4000 / binHz));
    let lg = 0, ar = 0, n = 0; for (let i = i0; i <= i1; i++) { const p = spec[i] + 1e-12; lg += Math.log(p); ar += p; n++; }
    const flat = Math.exp(lg / n) / (ar / n);           // 頻譜平坦度：雜訊接近 1、純音接近 0
    const loud = rms > Math.max(0.06, (base || 0.01) * 5);
    return {rms, flat, blowing: loud && flat > 0.18};
  }
  // 權限提示可能比清灰任務久。即使使用者在離開後才允許，也立刻關掉那次串流。
  let mic = null, micRequest = 0;
  function micStop() {
    micRequest++;
    if (!mic) return;
    mic.stream.getTracks().forEach(track => track.stop());
    mic.src.disconnect();
    mic = null;
  }
  async function micStart() {
    if (mic) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
    if (!unlock()) return false;
    const request = ++micRequest;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false, noiseSuppression:false, autoGainControl:false}});
      if (request !== micRequest) return false;
      const src = ac.createMediaStreamSource(stream), an = ac.createAnalyser(); an.fftSize = 1024; an.smoothingTimeConstant = 0; src.connect(an);
      mic = {stream, src, an, td:new Float32Array(an.fftSize), db:new Float32Array(an.frequencyBinCount), sp:new Float32Array(an.frequencyBinCount), base:0, n:0};
      return true;
    } catch (e) { return false; }
    finally {
      if (stream && mic?.stream !== stream) stream.getTracks().forEach(track => track.stop());
    }
  }
  // 讀一格：回傳 {rms, flat, blowing}；前 0.5 秒當作環境噪音的基準
  function micRead() {
    if (!mic) return null;
    mic.an.getFloatTimeDomainData(mic.td); mic.an.getFloatFrequencyData(mic.db);
    for (let i = 0; i < mic.db.length; i++) mic.sp[i] = Math.pow(10, mic.db[i] / 10);
    const r = blowFrame(mic.td, mic.sp, ac.sampleRate, mic.base);
    if (!r.blowing) { mic.n++; mic.base += (r.rms - mic.base) / Math.min(mic.n, 30); }
    return r;
  }
  const api = {unlock, play, buzz, micStart, micStop, micRead, blowFrame, get micOn() { return !!mic; }, get audio() { return ac ? ac.state : 'none'; }, log};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Feel = api;
})(typeof self !== 'undefined' ? self : this);
