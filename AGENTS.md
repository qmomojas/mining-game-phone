# 脈衝鎬（mining-game-phone）：給所有 agent 的規則

Codex、Claude 和其他 agent 都照這份做。`CLAUDE.md` 只是指回這裡。

## 這是什麼遊戲
- 電腦螢幕顯示第一人稱的超大礦坑，手機是礦鎬兼搖桿。
- 手機掃螢幕上的 QR code 配對，用 WebSocket 即時傳送動作感測。
- 玩家拿著手機做出真實的動作：揮鎬、橫揮、鑿是挖礦；切割輪廓、開刃研磨、錘擊附魔、淬火是打造武器（下一階段）。每個動作都有自己的手勢。
- 畫風：**《薩爾達傳說：曠野之息／王國之淚》風格**（2026-12-19 改定，見 `docs/decisions/0005-art-direction-zelda.md`）：繪畫感的風格化寫實、光影柔和、輕量優先。規則和效能目標見 `docs/art-style/README.md`。
- 企劃在 `docs/plan.md`，決策紀錄在 `docs/decisions/`。兩者衝突時，以最新的決策紀錄為準。

## 開工前必讀
1. `docs/decisions/` 最新的幾篇。
2. 做畫面、美術、模型、光影、特效：先讀 `docs/art-style/README.md`。畫風還沒定稿，第一步是提案。做礦鎬、武器、鍛造場景還要讀 `docs/art-style/forge-brief.md`（打造玩法對模型的限制）和參考影片 `docs/motion/refs/forge-ref.mp4`。
3. 做動作、動畫、手勢、打造演出：先讀 `docs/motion/`。每個手勢一張規格卡，有 4 格分鏡、節奏、感測判定和畫面要發生的事。動畫的時間要對上卡片的節奏，外觀怎麼呈現由美術設計。
4. 改連線或世界（礦脈、挖掘紀錄）：先讀 `docs/protocol.md` 和 `docs/decisions/0003-shared-finite-world.md`。`web/js/world.js` 的地形與礦脈計算必須保持跨瀏覽器一致（不要用 Math.sin、Math.random、Math.hypot 算地形或礦）。

## 資料夾
| 路徑 | 內容 |
|---|---|
| `web/` | 網站本體（Cloudflare 靜態檔）。`index.html` 是電腦螢幕端，`phone.html` 是手機搖桿 |
| `web/js/gesture.js` | 手勢辨識，純函式，瀏覽器和 node 共用 |
| `web/js/world.js` | 礦坑：3D 密度場、marching cubes、區塊串流、挖掘、生物發光裝飾 |
| `web/js/game.js` | 螢幕端：第一人稱、礦鎬、挖掘回饋、配對 |
| `web/js/phone.js` | 手機端：感測、手勢、瞄準、按住前進 |
| `web/assets/` | 遊戲用的模型（.glb）、貼圖。只放成品 |
| `worker/` | Cloudflare Worker 和 Durable Object（配對房間 Room、共用世界 World） |
| `dev/server.mjs` | 本機開發伺服器，不用裝套件，行為和 worker 一樣 |
| `art/blender/` | Blender 原始檔和產生模型的 Python 腳本 |
| `docs/` | 企劃、決策、畫風、動作規格、協定 |
| `tools/` | 工具，例如 `storyboard.py` 會重新產生手勢分鏡卡 |
| `tests/` | 測試 |

## 怎麼跑
```bash
node dev/server.mjs          # http://localhost:8787  電腦端
                             # http://localhost:8787/p/房間碼  手機端（本機沒有 https，iPhone 拿不到感測，請用部署版測真手機）
node tests/gesture.test.mjs  # 手勢辨識測試
python3 tools/storyboard.py  # 重新產生 docs/motion/ 的分鏡卡
```
部署：推到 `main` 後，GitHub Actions 會用 wrangler 部署到 Cloudflare（見 `.github/workflows/deploy.yml`）。

## 3D 美術（Blender）規則
- 用 Blender（建議 4.x 以上）建模。原始 `.blend` 和產生模型的腳本放 `art/blender/<東西>/`，匯出的 `.glb` 放 `web/assets/<分類>/`。
- 單位是公尺，Y 軸朝上（glTF 預設），原點放在物件的使用點：鎬柄握把、菇的根部、晶簇的底部。
- 預算（要在手機配對的一般筆電上跑得動）：
  - 第一人稱礦鎬 ≤ 8k 三角面，貼圖 ≤ 1024²
  - 環境小物件 ≤ 1.5k 三角面
  - 會大量重複的東西（菇、晶簇、垂絲）≤ 300 三角面，不用貼圖，用頂點色＋發光
- 發光的部分用 emissive；遊戲有 bloom，不要把發光做在貼圖裡。
- 不要用任何現成遊戲或電影的模型、貼圖、角色、logo。《阿凡達》和《魔物獵人：世界》只是氣氛方向，設計要原創。
- 交件時一定要附：
  - `web/assets/` 裡的 `.glb`
  - 遊戲內同一個鏡位的前後對照截圖（`docs/reviews/<日期>-<東西>/before.webp`、`after.webp`），用 `node dev/server.mjs` 開起來截
  - 有動作的東西，附照規格卡節奏錄的短影片或逐格圖
- 模型要接進遊戲：在 `web/js/` 載入（three.js r128 的 GLTFLoader），不要只放檔案。

## 通用規則
1. 只做有 issue 或有人指派的工作。一個 PR 只做一件事。
2. 不要為了符合文件去改既有行為。發現文件和程式不一致，就開 issue 說明。
3. 遊戲結果（挖到什麼、打造出什麼）之後會改由伺服器決定，不要在手機端決定結果。
4. 不要提交密鑰（Cloudflare token 只放 GitHub Secrets）。
5. 開 PR 時附截圖或影片，寫清楚怎麼驗證。合併到 `main` 要有人類核准。
6. 同一件事失敗 3 次就停下來，在 PR 或 issue 裡寫清楚卡在哪裡。
