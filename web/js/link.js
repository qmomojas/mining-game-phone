// 螢幕和手機共用的連線：自動重連、每 20 秒 ping 一次（行動網路和 Cloudflare 會切掉閒置連線）。
(function (root) {
  const base = () => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  function link(room, role, onMsg, onState) { return connect(`/ws?room=${encodeURIComponent(room)}&role=${role}`, onMsg, onState); }
  // 世界連線：所有螢幕共用的礦坑（種子＋挖掘紀錄）
  function world(id, onMsg, onState) { return connect(`/world?w=${encodeURIComponent(id)}`, onMsg, onState); }
  function connect(path, onMsg, onState) {
    let ws = null, alive = false, retry = 500, pingT = null, closed = false;
    function open() {
      ws = new WebSocket(base() + path);
      ws.onopen = () => { alive = true; retry = 500; onState && onState('open'); clearInterval(pingT); pingT = setInterval(() => send({t:'ping'}), 20000); };
      ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (_) { return; } if (m && typeof m.t === 'string' && m.t !== 'pong') onMsg(m); };
      ws.onclose = e => { alive = false; clearInterval(pingT); onState && onState(e.code === 4000 ? 'replaced' : 'closed');
        if (!closed && e.code !== 4000) setTimeout(open, retry = Math.min(retry * 2, 8000)); };
      ws.onerror = () => {};
    }
    function send(obj) { if (alive && ws.readyState === 1) { ws.send(JSON.stringify(obj)); return true; } return false; }
    open();
    return {send, get alive() { return alive; }, close() { closed = true; ws && ws.close(); }};
  }
  // 好唸、不會看錯的房間碼（沒有 0/O、1/I）
  function newCode(n = 4) { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; const r = crypto.getRandomValues(new Uint8Array(n)); for (const b of r) s += A[b % A.length]; return s; }
  root.Link = {link, world, newCode};
})(self);
