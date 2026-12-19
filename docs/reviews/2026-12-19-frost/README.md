# 霜林裂口 · 即時版

從大廳往下坡坑道看，雪線旁是霜燈穗與枯枝。支架每隔約 14 公尺出現，暖燈標出坑道寬度。地形由伺服器種子決定，沿用[定稿圖](../../art-style/proposals/frost/view.png)的視線與右手構圖。遊戲中的大廳仍有岩頂，入口不會預先顯示埋藏的銅片。

| 原版 | 即時版 |
| --- | --- |
| [![原版](before.webp)](before.webp) | [![即時版](after.webp)](after.webp) |
| [![局部開採](ore.webp)](ore.webp) | [![深入坑道](deep.webp)](deep.webp) |
| 入口左側試挖，橘光從新岩面裂隙透出 | 距大廳 43 公尺，地表積雪轉為薄霜 |

## 本機查看

在 repo 根目錄執行 `node dev/server.mjs`，開啟 <http://localhost:8787/>，選鍵盤滑鼠模式。WASD 移動，左鍵揮鎬，右鍵鑿。沿亮燈支架往裡走，觀察雪線變化。靠近含礦岩面揮鎬，碎石與新岩面上的發光粒會變多。礦種 1 在手機及螢幕端都顯示為銅頁石，編號、硬度與結算維持原值。

### 重現截圖與量測

一般的新世界會抽不同種子。若要重現圖中的岩壁，請在啟動本機伺服器前用以下指令建立獨立測試存檔。使用獨占建立，已存在就停止，避免覆蓋挖掘紀錄。

```sh
node --input-type=module -e "import fs from 'node:fs'; import {newMeta} from './worker/worldlog.js'; fs.mkdirSync('dev/.data',{recursive:true}); fs.writeFileSync('dev/.data/world-frost10.json', JSON.stringify({meta:{...newMeta('frost10'),seed:10},log:[]}),{flag:'wx'})"
node dev/server.mjs
```

開啟 <http://localhost:8787/?world=frost10>，按 P 關閉配對面板。等世界載入後，在瀏覽器主控台執行下列程式。保持頁面在前景，量測期間不要移動。

```js
const { P } = __game
P.pos.set(5.406, 0.05, -8.008)
P.yaw = -1.04
P.pitch = -0.09
console.table(await __game.benchmark())
```

使用 1280 × 720、裝置像素比 1。原版和即時版均在同一個本機世界、相同站位及朝向用 Chromium 截圖，落地高度和待機呼吸會有微小差異。露礦圖在獨立頁面用現有的 `W.raycast` 和 `W.carve` 對左壁試挖兩次，未寫入世界紀錄，因此圖中背包和全服鎬數不變。

### 效能

入口實測平均每幀 **53,009 個三角面、56 次 draw call**。Chromium 156、Linux 雲端 Xeon 8573C（2 vCPU 配額），ANGLE SwiftShader 軟體渲染，1280 × 720。10.299 秒取得 20 幀，平均 **1.94 FPS**。測試用 Playwright 攔截 CDN 請求，載入相同版本的 Three.js r128，略過 QR 產生器。

`__game.benchmark()` 會等待世界與裝備載入，預熱四幀後取至少十秒的 requestAnimationFrame 樣本。每次繪製前重設 renderer.info，包含實例、第一人稱和 bloom、色彩轉換等所有 pass。420 個漂浮光點另計。一般筆電的硬體加速 FPS 仍待實機驗證，請搭配繪圖晶片、瀏覽器及實際緩衝區尺寸記錄。

| 組件 | 每件三角面 |
| --- | ---: |
| 霜燈穗 / 霜葉蓮座 / 洞頂垂絲 | 272 / 224 / 240 |
| 枯枝 / 覆雪碎岩 / 銅頁石 | 240 / 260 / 192 |
| 含燈支架 | 912 |
| 弦月鎬含手臂、預設鎬頭與五級裝飾 | 4,358 |

## 製作與驗證

- [Blender 原檔與腳本](../../../art/blender/frost/)使用 Blender 4.3。用獨立程序執行 `blender -b --python-exit-code 1 -P art/blender/frost/build.py` 重建。原檔為方便檢查將零件排開，GLB 在移動前以各自原點匯出。握把原點是掌心，植物原點是根部。
- [美術層](../../../web/js/frost.js)使用三軸投影。1024² 的 shale.png 用 RG 儲存表面斜率、B 儲存層理、A 儲存雪斑。依朝向、水平距離和高度減少積雪，挖掘標記使新切面露出灰色頁岩。材質不位移頂點。礦片顏色可改 `Frost.palette`。植物和道具用頂點色及 `_GLOW` 自發光強度，按類別合併實例，視野或區塊變更時重整。
- `node tests/frost.test.mjs` 檢查 GLB 接點、頂點色、發光屬性與三角面預算。`node tests/gesture.test.mjs` 檢查既有手勢。另與主分支比對種子 10、424242、4294967294 的區塊頂點、密度取樣、礦距、挖掘結果和重播後重新載入的網格。
- [揮鎬逐格圖](swing.webp)依遊戲現有 480 ms 下劈動畫擷取 0、144、240、480 ms。手勢卡標示 600 ms，這次只調整模型在畫面裡抬起和落下的幅度，保留現行命中時機。

### 打造外觀測試

預設展示傳說級。下列操作只切換本機顯示，不發送打造結果。目標資料是由左至右的毫米截面，每列依序是 x、下刃 y、鎬背 y，適用上下邊界各有一個交點的輪廓。建議最多 200 列。第二個參數是板厚，第三個是研磨角，0 代表尚未開刃。

```js
const forge = await __game.forge
const cut = Frost.target.map(row => row.slice())
cut[4][2] -= 24
forge.cut(cut, 24, 0)
forge.cut(cut, 24, 32)
forge.temperature(0.7)
forge.temperature(0)
forge.quality(1)
forge.quality(5)
```

`socket_head` 接程式產生的鎬頭與套環，`socket_gem` 接晶核座。2 至 5 級依序在 `socket_ornament_*` 加刻紋、光帶、晶核、金飾。刃側光線沿切割資料更新，品質不會修復缺口。溫度 0 至 1 依序經過冷鋼、暗紅、橘與亮黃。這次交付外觀模組，沿用既有挖掘玩法，尚未接入日後的手機打造流程。
