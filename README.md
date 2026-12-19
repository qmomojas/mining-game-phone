# 脈衝鎬（mining-game-phone）

電腦螢幕玩第一人稱挖礦，手機當礦鎬：掃 QR code 配對，揮下去就挖。

- 本機：`node dev/server.mjs`，開 http://localhost:8787
- 手勢測試：`node tests/gesture.test.mjs`
- 規則（Claude、Codex 共用）：`AGENTS.md`
- 手勢分鏡草稿：`docs/motion/index.html`
- 部署：推到 `main` 會自動部署到 Cloudflare。第一次要先在 repo 的 Settings › Secrets 加 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`。
