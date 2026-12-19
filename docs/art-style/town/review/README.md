# 村落、弦月鎬與鍛造工作台

收購站的雙盤秤旁擺了四種礦樣，鍛造坊的爐火會照亮爐口、工具和地面。兩站都朝向出生點。弦月鎬隨材質換色，品質從 +0 到 +4 依序增加刻飾、鑲線、晶核和繫帶。更高品質沿用 +4 外觀，數值仍由伺服器決定。

其他玩家換上頭燈、護目鏡與工具腰帶，右肩帶動手臂與礦鎬。鍛造四步共用主畫面的 WebGL 渲染器，打開工作台時暫停繪製礦坑，保留原有精準度計算及伺服器結果。

## 本機驗證

1. 切到 `art/town-interfaces`，在專案根目錄執行 `node dev/server.mjs`。
2. 開啟 [苔火谷](http://localhost:8787/?art=moss) 或 [夜鐘窟](http://localhost:8787/?art=dusk)。按 P 收起配對面板，朝兩道光柱看。右邊是收購站，左邊是鍛造坊。
3. 在第二個瀏覽器設定檔開啟同一世界，靠近另一位玩家看名牌、鎬色與揮鎬。配對後可在站點旁用手機賣礦或選鋼胚。在本機測試服可於電腦端主控台執行 `__game.devGive(20, 2000)` 補測試材料。
4. 在開啟硬體加速的筆電上，以 1920 × 1080 視窗執行 `await Grotto.ready(); await __game.benchmark()`，確認回傳的 width、height、fps、peakTriangles、peakCalls。

## 1080p 即時量測

**這台機器的 FPS 低於目標。** 雲端 Linux 的 CPU 配額為兩核心，處理器是 Intel Xeon Platinum 8573C，Chromium 156.0.8078.79 透過 ANGLE SwiftShader 軟體渲染。內顯穩定 60 FPS、最低 45 FPS 仍待實機確認。每次取樣至少 5 秒，低幀率下樣本很少，不能從 FPS 差值推論加速幅度。

| 畫風和場景 | FPS 前 → 後 | 三角面峰值 前 → 後 | draw calls 峰值 前 → 後 | 新版幀數 |
| --- | ---: | ---: | ---: | ---: |
| 苔火谷・村子 | 1.51 → 1.44 | 37,424 → 42,748 | 61 → 49 | 8 |
| 苔火谷・錘擊 | 1.31 → 1.53 | 37,130 → 8,388 | 56 → 4 | 8 |
| 夜鐘窟・村子 | 1.70 → 1.13 | 37,338 → 42,660 | 61 → 49 | 6 |
| 夜鐘窟・錘擊 | 1.00 → 1.35 | 37,044 → 8,388 | 56 → 4 | 7 |

使用種子 10，等資產完成載入後以正常動畫更新呼叫 `__game.benchmark(5000)`。村子同時看見兩站、一位其他玩家、虹晶鎬 +4，新版還套用了細分切線。錘擊量測在等待下錘時進行。舊版錘擊的 WebGL 數字只計入 2D 疊層背後的礦坑。兩版的 FPS 都含畫布與瀏覽器開銷。

新版兩個量測鏡位的三角面和繪製次數都在 80,000 / 60 以內。另以截圖逐幀檢查切割至淬火與爆炸，為 7,904–10,804 個三角面、4–6 次繪製。截圖使用固定時間步進，不納入 FPS。

## 同鏡位前後對照

每張左側為 `e9d77d1`，右側為本分支。點圖可看大圖。礦鎬由上而下為鐵 +0、銅頁 +1、翠晶 +2、熔晶 +3、虹晶 +4。兩欄以相同範圍裁出手持區。材質和品質可以獨立組合。

| 項目 | 苔火谷 moss | 夜鐘窟 dusk |
| --- | --- | --- |
| 出生點前方 | [![苔火谷出生點前方](moss/village.webp)](moss/village.webp) | [![夜鐘窟出生點前方](dusk/village.webp)](dusk/village.webp) |
| 收購站 | [![苔火谷收購站](moss/sell.webp)](moss/sell.webp) | [![夜鐘窟收購站](dusk/sell.webp)](dusk/sell.webp) |
| 鍛造坊 | [![苔火谷鍛造坊](moss/forge.webp)](moss/forge.webp) | [![夜鐘窟鍛造坊](dusk/forge.webp)](dusk/forge.webp) |
| 五級弦月鎬 | [![苔火谷五級弦月鎬](moss/picks.webp)](moss/picks.webp) | [![夜鐘窟五級弦月鎬](dusk/picks.webp)](dusk/picks.webp) |
| 其他玩家 | [![苔火谷其他玩家](moss/miner-0.webp)](moss/miner-0.webp) | [![夜鐘窟其他玩家](dusk/miner-0.webp)](dusk/miner-0.webp) |
| 切割 | [![苔火谷切割](moss/cut.webp)](moss/cut.webp) | [![夜鐘窟切割](dusk/cut.webp)](dusk/cut.webp) |
| 開刃 | [![苔火谷開刃](moss/edge.webp)](moss/edge.webp) | [![夜鐘窟開刃](dusk/edge.webp)](dusk/edge.webp) |
| 錘擊成功 | [![苔火谷錘擊成功](moss/hammer.webp)](moss/hammer.webp) | [![夜鐘窟錘擊成功](dusk/hammer.webp)](dusk/hammer.webp) |
| 爆炸 | [![苔火谷爆炸](moss/boom.webp)](moss/boom.webp) | [![夜鐘窟爆炸](dusk/boom.webp)](dusk/boom.webp) |
| 淬火 | [![苔火谷淬火](moss/quench.webp)](moss/quench.webp) | [![夜鐘窟淬火](dusk/quench.webp)](dusk/quench.webp) |

## 逐格動作

礦工上排為原版，下排為新版。由左至右為 0、80、160、336 ms。

[![苔火谷揮鎬](moss/swing.webp)](moss/swing.webp)

[![夜鐘窟揮鎬](dusk/swing.webp)](dusk/swing.webp)

工作台依序是切割（起始、800、2400、3200 ms）、開刃（起始、500、2500、3000 ms）、錘擊成功及爆炸（各起始、180、600、900 ms）、淬火（起始、300、600、1600 ms）。起始格為第一個可見畫格（16 ms）。依動作卡取樣，切割與開刃仍使用遊戲原本的 11 秒和 24 秒。

[![鍛造動作逐格圖](forge-motion.webp)](forge-motion.webp)

## 串接與限制

本次從 `e9d77d1` 開分支，僅修改 `web/js/grotto.js`、`web/js/forge3d.js`、`web/assets/town/`、`docs/art-style/town/`。

- `Grotto.station(kind)` 以地面為原點。兩座攤位分別合批為 3,010 和 3,604 個三角面，中文字牌與爐光另繪。局部正面為 +Z，放進遊戲現有的站點父節點時，店面會朝向出生點。兩件同步建立的物件 `fire`、`fireLight` 由現有主程式控制閃動。
- `Grotto.equip(group)` 建立新手鐵鎬，`Grotto.setPick(group, {tier, q})` 更新鎬頭與加飾，保留 Y 軸握柄與原本的 VR −Z 前尖。精細切線只存在當次鍛造與成功裝備後的本機畫面。刀胚擠出略過右端重疊的回折點，畫線和評分仍走完整輪廓。伺服器未保存逐點切線，重新載入後依現有缺口旗標顯示示意缺口。
- `Grotto.miner(name, tier)` 共用 1,490 個三角面的幾何，身體與右臂各一次繪製，名牌另計。`setTier()` 只換材質參數。礦工在首次遇見其他玩家時載入，品質飾件在首次需要時載入。
- `window.ForgeScene.make(canvas)` 可獨立使用，遊戲中透過 Grotto 的場景繪製回呼共用 WebGL。未改 `game.js`、`forgeui.js`、`worker/`、手機端、手勢、地形、礦脈、挖掘或碰撞函式。
- 既有 `tests/grotto.test.mjs` 的 `42bdc0a` 挖掘預期值在本分支起點就不符，本次保留原測試。在暫存目錄分別執行 `e9d77d1` 和本分支，比對種子 10、424242 的網格、礦石提示、挖掘與回放，輸出一致。

## 驗證結果

- 以兩個瀏覽器設定檔和手機控制頁連到獨立的本機伺服器。賣礦收到 693 金幣，完成切割、開刃、錘擊與淬火後裝備翠晶鎬 +1，兩端各看到一名其他玩家，無頁面錯誤。
- 雲端軟體渲染同時跑截圖時，原本即時流程在切割逾時。上述流程測試改為按固定時間步進執行切割與開刃，再由遊戲送出結果，沿用伺服器的錘擊與結算。這次驗證未使用實體手機感測器。
- 鎬件與站點、鍛造計分、手勢、手感、遊戲規則、區域及舊版霜林資產測試均通過。


## 重現檢查

[Blender 原始檔與產生腳本](../source/) 和 [遊戲用 GLB](../../../../web/assets/town/) 均在本分支。模型與著色皆自行製作。兩款畫風各載入 7 個 GLB（兩站、礦工及四組鎬件），測試已檢查名牌淨空及模組載入後的握點。模型重建使用 Blender 4.3，檢查使用 Node 24、Python Playwright、Chromium 和可顯示繁中的字型。

```sh
node docs/art-style/town/pick.test.mjs
node docs/art-style/town/forge-art.test.mjs
python3 docs/art-style/town/review.py --out /tmp/town-before --before --bench --swiftshader
python3 docs/art-style/town/review.py --out /tmp/town-after --bench --swiftshader
python3 docs/art-style/town/review.py --out /tmp/town-motion --only motion --modes moss --swiftshader
```

[重現腳本](../review.py) 使用獨立暫存目錄、遊戲開發伺服器和兩個全新世界。`--before` 從 Git 取出分支起點。硬體加速環境可移除 `--swiftshader`，用 `--bench-only` 單獨量效能。

截圖解析度 1280 × 720，動作卡工作台為 768 × 432。兩版都隱藏配對、教學、聲音提示、訊息與導航箭頭。測試在頁內送入固定的裝備與玩家位置資料，並提供錘擊成功、爆炸兩種測試結果。切割抖動、孢子、火光和待機動畫可能有差異。對照圖只做相同裁切、縮放、並排及 WebP 編碼。

| 原始紀錄 | 基準版 | 新版 |
| --- | --- | --- |
| 苔火谷 | [即時量測](moss/bench-base.json) · [截圖統計](moss/stats-base.json) | [即時量測](moss/bench-final.json) · [截圖統計](moss/stats-final.json) |
| 夜鐘窟 | [即時量測](dusk/bench-base.json) · [截圖統計](dusk/stats-base.json) | [即時量測](dusk/bench-final.json) · [截圖統計](dusk/stats-final.json) |
