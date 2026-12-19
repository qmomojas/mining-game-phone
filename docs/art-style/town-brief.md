# 給 3D 美術：大廳的收購站、鍛造坊、礦鎬等級（2026-12-19）

現在遊戲裡是用方塊和圓柱湊的暫代模型（`web/js/game.js` 的 `buildStations`），鍛造畫面是 2D 疊層（`web/js/forgeui.js`）。請照 `docs/art-style/README.md` 的薩爾達風格做正式版本，效能預算照舊。

1. **收購站**（大廳出生點右前方約 3.4 m）：木造櫃台、秤、礦石展示，招牌「收購站」。玩家站在旁邊時會亮起提示。
2. **鍛造坊**（左前方約 3.4 m）：鐵砧、爐火（要有火光，現在是一顆點光源）、水桶（淬火）、砂輪（切割、開刃）。
3. **鍛造四步驟的 3D 畫面**（取代 2D 疊層）：切割時鋼胚貼著砂輪、火花沿著輪廓；開刃時刀刃發熱變色；錘擊時鐵砧上鎚子落下、品質越高刀身越亮；爆炸要有碎片飛散；淬火冒蒸氣。
4. **礦鎬五個等級**：鐵、銅頁、翠晶、熔晶、虹晶，同一個握把、鎬頭換材質與發光（照 `forge-brief.md` 的模組化設計）。品質 +N 有外觀層級（`forge-brief.md` 的品質疊加）。
5. **其他玩家**：現在是圓柱身體＋球頭＋簡單鎬，需要一個寫實、輕量的礦工角色（第三人稱看得到），手上的鎬顏色跟等級一樣，有揮鎬動作。

## 接口（2026-12-20 已在 main 預留，美術 PR 不用改 game.js）
遊戲會自動偵測，有就用正式模型、沒有就用暫代模型。美術 PR 只改 `web/js/grotto.js`、`web/js/forge3d.js`、`assets/`、`docs/art-style/`：
- `Grotto.station(kind)`：kind 是 `'sell'` 或 `'forge'`，回傳 Group，原點在地面、正面朝 +z（玩家從出生點走過去的方向）。招牌做在模型裡。
  鍛造坊的爐火物件命名 `fire`（會被放大縮小閃動）、爐火點光源命名 `fireLight`（會被調亮度）。
- `Grotto.setPick(group, {tier, q})`：換礦鎬外觀（tier 0–4：鐵、銅頁、翠晶、熔晶、虹晶；q＝品質 +N）。group 就是 `Grotto.equip(group)` 那個。
  `Grotto.equip(group)` 維持原樣（新手鐵鎬）。換完遊戲會重算鎬尖：鎬頭最上面那段裡最前面（-z，轉向後）的頂點就是 VR 碰撞點，要有明顯的尖端。
- `Grotto.miner(name, tier)`：回傳 `{group, arm, setTier?}`。group 原點在腳底、面向 -z；arm 是右手轉軸，揮鎬時遊戲繞 x 軸轉它；setTier(tier) 換手上鎬的外觀。名字標籤遊戲會加在 y=2.1。
- `window.ForgeScene`：在 `web/js/forge3d.js` 定義，介面和 `web/js/forgeui.js` 的 ForgeUI 一樣（`make(canvas)` → `{begin, input, result, frame, close, step, state}`），量精準度的邏輯照抄 forgeui.js 不要改。
