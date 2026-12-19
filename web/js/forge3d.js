// 3D 鍛造畫面（由 3D 美術 Codex 製作）。定義 window.ForgeScene 後，遊戲就會改用它，取代 web/js/forgeui.js 的 2D 疊層。
// 介面要和 ForgeUI 一樣：ForgeScene.make(canvas) → {begin(step, info), input({rel, gesture}), result(r), frame(dt), close(), step, state}
// 量精準度的邏輯照 forgeui.js，不要改；只換畫面。目前還沒做，保持空的。
