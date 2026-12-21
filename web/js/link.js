// 螢幕和手機共用的配對與世界連線。只有目前這條連線可以送訊息和排定重連。
(function (root) {
  const base = () => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  function link(room, role, onMsg, onState) { return connect(`/ws?room=${encodeURIComponent(room)}&role=${role}`, onMsg, onState); }
  function world(id, onMsg, onState) { return connect(`/world?w=${encodeURIComponent(id)}`, onMsg, onState); }
  function connect(path, onMsg, onState) {
    const OPEN_TIMEOUT = 15000, PING_INTERVAL = 20000, PONG_TIMEOUT = 10000;
    let current = null, timer = null, retry = 1000, terminal = false, paused = false;

    // At most one timer: waiting to retry, waiting to open, idle, or waiting for pong.
    function wait(fn, ms) {
      clearTimeout(timer);
      timer = setTimeout(fn, ms);
    }
    function release() {
      clearTimeout(timer);
      const old = current;
      current = null;
      if (old && old.readyState < 2) old.close();
    }
    function disconnect() {
      release();
      if (!paused && !terminal) {
        wait(open, retry);
        retry = Math.min(retry * 2, 8000);
      }
      onState?.('closed');
    }
    function stop(state) {
      if (terminal) return;
      terminal = true;
      release();
      root.removeEventListener('pagehide', hide);
      root.removeEventListener('pageshow', show);
      root.removeEventListener('online', resume);
      root.removeEventListener('offline', disconnect);
      document.removeEventListener('visibilitychange', visible);
      onState?.(state);
    }
    function send(obj) {
      if (current?.readyState !== 1) return false;
      const data = JSON.stringify(obj);
      try { current.send(data); return true; }
      catch { disconnect(); return false; }
    }
    function probe() {
      if (send({t:'ping'})) wait(disconnect, PONG_TIMEOUT);
    }
    function open() {
      if (current || paused || terminal) return;
      clearTimeout(timer);
      let ws;
      try { ws = new WebSocket(base() + path); }
      catch { wait(disconnect, 0); return; }
      current = ws;
      wait(disconnect, OPEN_TIMEOUT);
      ws.onopen = () => {
        if (ws !== current) return;
        wait(probe, PING_INTERVAL);
        onState?.('open');
      };
      ws.onmessage = e => {
        if (ws !== current) return;
        let m;
        try { m = JSON.parse(e.data); } catch { return; }
        if (!m || typeof m.t !== 'string') return;
        retry = 1000;
        if (m.t === 'pong') wait(probe, PING_INTERVAL);
        else onMsg(m);
      };
      ws.onclose = e => {
        if (ws !== current) return;
        if (e.code === 4000) stop('replaced');
        else disconnect();
      };
    }

    // A restored page can retain a stale TCP connection or a frozen retry timer.
    function hide(e) {
      if (!e.persisted) { stop('closed'); return; }
      paused = true;
      disconnect();
    }
    function show() {
      if (!paused) return;
      paused = false;
      open();
    }
    function resume() {
      if (current?.readyState === 1) probe();
      else open();
    }
    function visible() { if (!document.hidden) resume(); }
    root.addEventListener('pagehide', hide);
    root.addEventListener('pageshow', show);
    root.addEventListener('online', resume);
    root.addEventListener('offline', disconnect);
    document.addEventListener('visibilitychange', visible);
    open();
    return {send, get alive() { return current?.readyState === 1; }, close: () => stop('closed')};
  }
  // 好唸、不會看錯的房間碼（沒有 0/O、1/I）
  function newCode(n = 4) { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; const r = crypto.getRandomValues(new Uint8Array(n)); for (const b of r) s += A[b % A.length]; return s; }
  root.Link = {link, world, newCode};
})(self);
