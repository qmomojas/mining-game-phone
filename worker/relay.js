// The relay only admits controller input from a pad and feedback from a screen.
// Room lifecycle messages (hello, peer, pong) belong exclusively to the server.
const commands = new Set(['name', 'home', 'weak', 'recenter', 'q', 'g', 'look', 'move', 'turn', 'act', 'blow', 'blowp', 'rec', 'mode']);
const feedback = new Set(['hit', 'tap', 'prox', 'trail', 'me', 'dust', 'mode']);
const actions = new Set(['guideOre', 'mineOn', 'mineOff', 'listen', 'market', 'home', 'region', 'close', 'sell', 'forgeStart', 'forgeResume', 'hammer', 'quench', 'abort', 'pause', 'holdOn', 'holdOff']);

// Native clients can omit Origin. Browser upgrades must be same-origin.
export function allowOrigin(origin, httpOrigin) {
  return origin == null || origin === httpOrigin;
}

export function relayMessage(role, msg) {
  if (typeof msg !== 'string' || msg.length > 4096) return null;
  let m;
  try { m = JSON.parse(msg); } catch { return null; }
  if (role === 'screen') {
    if (!feedback.has(m?.t)) return null;
    if (m.t === 'me' && m.me) {
      // A paired phone does not need the browser's ledger identifier.
      if (typeof m.me !== 'object' || Array.isArray(m.me)) return null;
      delete m.me.pid;
      return JSON.stringify(m);
    }
    return msg;
  }
  if (role !== 'pad' || !commands.has(m?.t)) return null;
  switch (m.t) {
    case 'q': {
      if (!Array.isArray(m.q) || m.q.length !== 4 || !m.q.every(Number.isFinite)) return null;
      const length = Math.hypot(...m.q);
      if (length < 0.9 || length > 1.1 || (m.ts != null && !Number.isFinite(m.ts))) return null;
      break;
    }
    case 'move':
      if (![m.x ?? 0, m.y ?? 0, m.f ?? 0].every(v => Number.isFinite(v) && Math.abs(v) <= 1)) return null;
      break;
    case 'look': if (!Number.isFinite(m.y) || Math.abs(m.y) > 360) return null; break;
    case 'turn': if (!Number.isFinite(m.dx)) return null; break;
    case 'g': if (m.s != null && !Number.isFinite(m.s)) return null; break;
    case 'act': if (!actions.has(m.a)) return null; break;
    case 'name': if (typeof m.name !== 'string') return null; break;
    case 'blow': if (typeof m.ok !== 'boolean') return null; break;
    case 'blowp': if (!Number.isFinite(m.p)) return null; break;
    case 'rec':
      if (!Number.isSafeInteger(m.part) || m.part < 0 || !Array.isArray(m.d) || m.d.length > 80) return null;
      break;
  }
  return msg;
}
