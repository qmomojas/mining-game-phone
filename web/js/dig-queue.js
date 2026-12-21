// 只在伺服器確認寫入後移除。op 跨重連保留，同分頁重新整理時也能恢復。
(function (root) {
  const MAX = 256;
  function create(key, storage, send, warn) {
    let items = [];
    try {
      const saved = JSON.parse(storage?.getItem(key) || '[]');
      if (Array.isArray(saved)) items = saved.slice(0, MAX).filter(m =>
        m?.t === 'carve' && /^[0-9a-f]{24}$/.test(m.op) &&
        [m.x,m.y,m.z,m.R,m.pw,m.ry].every(Number.isFinite) && m.R > 0 && m.R <= 2.2 &&
        Math.abs(m.x) <= 226 && Math.abs(m.z) <= 226 && Math.abs(m.y) <= 15 &&
        m.ry >= .5 && m.ry <= 1.2 && m.pw > 0 && m.pw < 9);
    } catch { /* 隱私模式下仍可使用記憶體佇列 */ }
    let online = false, next = 0, timer, warned = false;
    const flight = new Map();
    function save() {
      try {
        if (items.length) storage.setItem(key, JSON.stringify(items));
        else storage.removeItem(key);
      } catch {
        if (!warned && items.length) { warned = true; warn('待同步紀錄暫存在記憶體，請先別重新整理'); }
      }
    }
    // 4 筆並行，間隔 80 ms，低於伺服器每秒 16 筆上限。背景分頁恢復時不補發突波。
    function pump() {
      clearTimeout(timer);
      if (!online || !items.length) return;
      const now = Date.now();
      for (const [op, until] of flight) if (until <= now) flight.delete(op);
      const m = flight.size < 4 && items.find(v => !flight.has(v.op));
      if (m && now >= next) {
        next = now + 80;
        if (send(m)) flight.set(m.op, now + 8000);
      }
      if (online) {
        const wake = flight.size < Math.min(4, items.length) ? next : Math.min(...flight.values());
        timer = setTimeout(pump, Math.max(1, wake - now));
      }
    }
    function remove(op) {
      const i = items.findIndex(m => m.op === op);
      if (i < 0) return;
      items.splice(i, 1);
      flight.delete(op);
      save();
      pump();
    }
    return {
      get length() { return items.length; },
      get full() { return items.length > MAX - 4; },
      add(c) {
        if (items.length >= MAX) throw Error('dig queue full');
        const bytes = crypto.getRandomValues(new Uint8Array(12));
        const op = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
        items.push({...c, t:'carve', op});
        save();
        pump();
      },
      pause() { online = false; clearTimeout(timer); flight.clear(); },
      // 已在本機挖開、但回覆遺失的紀錄不能再套用一次。冷啟動則重播完整紀錄。
      reconcile(recent, replay, restore) {
        const confirmed = new Map(recent.map(e => [e.op, e.n]));
        const skip = new Set();
        items = items.filter(m => {
          if (!confirmed.has(m.op)) return true;
          if (!restore) skip.add(confirmed.get(m.op));
          return false;
        });
        replay(skip, restore ? items.slice() : []);
        save();
        online = true;
        pump();
      },
      ack:remove,
      reject(op, reason) {
        if (reason !== 'rate') { remove(op); warn('挖掘超出世界限制，請重新整理以校正岩壁'); return; }
        flight.delete(op);
        next = Date.now() + 1050;
        pump();
      }
    };
  }
  root.DigQueue = {create};
})(globalThis);
