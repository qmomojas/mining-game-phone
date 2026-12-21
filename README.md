# 脈衝鎬 · 深層礦脈

電腦顯示第一人稱礦坑，手機可以當礦鎬和搖桿。沿著金色閃光挖礦，回村賣掉部分礦石，再用留下的材料鍛造下一把鎬。每個世界的礦藏有限，所有玩家共用同一份挖掘紀錄。

## 立即試玩

使用 Node.js 22 或更新版，不需安裝遊戲相依套件。

```sh
node dev/server.mjs
```

電腦開啟 [苔火谷](http://localhost:8787/?art=moss) 或 [夜鐘窟](http://localhost:8787/?art=dusk)。選單可以切換畫風，會保留目前的礦區和畫質設定。

| 操作 | 電腦 | 手機 |
|---|---|---|
| 進入遊戲 | 點「用鍵盤滑鼠玩」 | 掃 QR 碼，按開始或選純觸控 |
| 走路、轉向 | WASD、滑鼠，Esc 放開滑鼠 | 搖桿與歸零 |
| 採礦 | 左鍵揮鎬、右鍵鑿岩 | 走到岩壁前一步，小幅揮動或點揮鎬 |
| 回村 | H | 按住回村一秒 |
| 交易與鍛造 | E 開關站點，Esc 暫停 | 站點抽屜內選擇操作 |
| 配對、引導 | P 重新顯示 QR 碼，G 收起引導 | 換房可重新配對 |

握緊手機，與人、家具和螢幕保持距離。**手機無法用電腦的 localhost 位址。** 同一區網可在電腦瀏覽器用電腦的區網 IP 開啟遊戲，再掃螢幕上的 QR 碼。一般 HTTP 網址可試觸控，動作感測與麥克風要用 HTTPS 並取得授權。拒絕權限仍可用按鈕、搖桿和手指擦灰。

## 存檔與效能

- 預設礦區為 `w1`，加上 `?world=demo` 進入獨立測試礦區。本機資料保存在 `dev/.data/`，可用 `DEV_DATA_DIR` 指定其他資料夾。正式世界由 Cloudflare Durable Objects 保存。
- 玩家身分保存在電腦的瀏覽器，帳本依礦區保存。清除網站資料、換瀏覽器或使用私密模式可能無法找回進度。配對碼只分享給自己的手機。
- 連入世界後斷線，挖掘先留在同分頁的待同步佇列。等待數字歸零再關閉分頁。交易與鍛造需連線。開場連線失敗可單機試玩，試玩不會保存。按 R 可重試連線。
- 預設依幀率調整 3D 解析度。`?quality=lite` 固定使用最多 720p 的像素數，`?quality=high` 最多 1080p。開發者工具執行 `await __game.benchmark(10000)` 可讀取 FPS、幀時間、三角面數與繪製次數。

## 驗證與發佈

```sh
node --test --test-concurrency=1
python3 -m pip install playwright==1.62.0
python3 -m playwright install chromium
python3 tests/phone_controller.py
python3 tests/release_e2e.py
```

瀏覽器測試會建立獨立的本機環境。PR 會跑語法、Node 測試、兩組瀏覽器測試與 Wrangler 模擬打包。人工核准合併後，只有通過檢查且仍為最新的 `main` 會自動部署。需在 GitHub Actions Secrets 設定 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`，缺少時會略過部署並發出警告。

[上線候選版實測與截圖](docs/reviews/2026-12-21-release/README.md) · [連線協定](docs/protocol.md) · [操作分鏡](docs/motion/index.html) · [協作規則](AGENTS.md)
