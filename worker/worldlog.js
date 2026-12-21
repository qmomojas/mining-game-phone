// 世界紀錄的共用規則：Cloudflare 的 World（Durable Object）和本機 dev/server.mjs 都用這份，行為才會一致。
// 一個世界 = 一個種子（建立時隨機抽一次，之後永遠不變）+ 所有人的挖掘紀錄（只會增加，不會補回礦）。

export const WORLD_RADIUS = 220;          // 要和 web/js/world.js 的 RMAX 一致：礦坑有限，不會往外延伸
export const PAGE = 1500;                 // 每頁幾筆挖掘紀錄（存檔和傳輸都用這個分頁）
export const PER = 6;                     // 一筆 = [x, y, z, 半徑, 力道, 垂直比例]
const WORLD_ID = /^[a-z0-9-]{1,32}$/;

export const validWorldId = id => typeof id === 'string' && WORLD_ID.test(id);

export function newMeta(id) {
  const r = new Uint32Array(1); crypto.getRandomValues(r);
  return {id, seed:(r[0] >>> 0) || 1, created:Date.now(), n:0, mined:[0, 0, 0, 0, 0]};
}

// 檢查一筆挖掘；不合法回傳 null。數字取到小數第二位，紀錄才小。
export function cleanCarve(m) {
  const num = v => (typeof v === 'number' && isFinite(v) ? Math.round(v * 100) / 100 : NaN);
  const x = num(m.x), y = num(m.y), z = num(m.z), R = num(m.R), pw = num(m.pw), ry = num(m.ry);
  if (![x, y, z, R, pw, ry].every(Number.isFinite)) return null;
  if (x * x + z * z > (WORLD_RADIUS + 6) ** 2 || y < -15 || y > 15) return null;
  // The 1.2 m strike through a broken rainbow crystal has power
  // round(2.9 * (1.4 + 2.6 * 0.6), 2) = 8.58. It must replay on every peer.
  if (!(R > 0 && R <= 2.2 && pw > 0 && (pw <= 8 || (R === 1.2 && pw === 8.58)) && ry >= 0.5 && ry <= 1.2)) return null;
  // 舊客戶端仍可能送 mined。只有伺服器按種子及歷史算出的數量可用於記帳。
  return {c:[x, y, z, R, pw, ry]};
}

// 每個連線的頻率限制：每秒最多 16 筆挖掘（一鎬最多會挖 4 團：坑口、貼地、往礦心兩團）
export function rateOk(st, now) {
  if (st.t == null || now - st.t >= 1000) { st.t = now; st.n = 0; }
  return ++st.n <= 16;
}
