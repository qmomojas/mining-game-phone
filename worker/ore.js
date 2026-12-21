// 世界種子與已提交的六欄挖掘紀錄是唯一依據，不使用客戶端提供的礦量。
// world.js is also served as a classic script. With a null scene it has no
// renderer dependencies, and generates only the mineral cells of one column.
import '../web/js/world.js';

export function oreIndex(seed) {
  const {deposits, affect, chunkWidth} = globalThis.MineWorld.makeWorld(null, {seed});
  const columns = new Map();

  function visit(c, tally) {
    const [x, , z, r] = c;
    for (let a = Math.floor((x - r) / chunkWidth); a <= Math.floor((x + r) / chunkWidth); a++) {
      for (let b = Math.floor((z - r) / chunkWidth); b <= Math.floor((z + r) / chunkWidth); b++) {
        const key = a * 4096 + b;
        let col = columns.get(key);
        if (!col) {
          col = {cells:null, history:[]};
          columns.set(key, col);
        }
        if (!col.cells) {
          if (!tally) {
            col.history.push(c);
            continue;
          }
          // Cold start indexes the log by column. Replay a column only when
          // first needed, then release its history and apply new digs in place.
          col.cells = deposits(a, b);
          for (const past of col.history) affect(col.cells, past);
          col.history = null;
        }
        affect(col.cells, c, tally);
      }
    }
  }

  return {
    recordPage(flat) {
      for (let i = 0; i + 5 < flat.length; i += 6) visit(flat.slice(i, i + 6));
    },
    record(c) { visit(c); },
    assess(c) {
      const tally = [0, 0, 0, 0, 0];
      visit(c, tally);
      return tally;
    },
  };
}
