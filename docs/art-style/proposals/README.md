# 脈衝鎬 ｜ 三種第一人稱礦坑風格

三案都從離地約 1.65 公尺的視角看向下一段路，右手持鎬，保留中央瞄準空間。點進各案可看全圖、色票和物件設計。

| [霜林裂口](frost/) | [潮汐鹽廳](brine/) | [燼環豎井](caldera/) |
| --- | --- | --- |
| [![雪地礦口](frost/view.png)](frost/view.png) | [![退潮岩廳](brine/view.png)](brine/view.png) | [![火山斷層](caldera/view.png)](caldera/view.png) |
| 看雪影、銅片和坑口深度 | 看水面、發光傘和橋下的路 | 看熱霧、冷綠礦帶和採掘設施的尺度 |

## 礦脈與探索

[世界規則 0003](../../decisions/0003-shared-finite-world.md)　新世界建立時，在有限的礦坑邊界內隨機生成礦脈，全服共用分布與開採紀錄，重連不重抽，挖完不補生，也不向外無限延伸。

構圖上，每一簇露頭都有盡頭，下一段可能被碎石、積雪或岩壁遮住。發光植物依水氣與溫度分布，不能保證附近一定有礦。圖中的礦位為展示物件而安排，尺寸與方向用固定種子產生，方便重算比較。這份提案沿用遊戲的共用世界規則，沒有改動生成或存檔。

## 檢視與重算

使用 Blender 4.3 的 Cycles 與 OpenImageDenoise。打開各案的 `scene.blend`，按 F12 檢視。場景用公尺製作，材質、幾何與光源均由腳本建立，沒有外部貼圖依賴。雪地圖只取使用者提供畫面的眼前雪岩、林間光影與遠霧作為氣氛參考。

從 repo 根目錄執行對應指令可重建場景並覆寫該案定稿圖。請在獨立的 Blender 程序執行，腳本會清空當前場景。

```sh
blender -b --python-exit-code 1 -P art/blender/proposals/frost/build.py
blender -b --python-exit-code 1 -P art/blender/proposals/brine/build.py
blender -b --python-exit-code 1 -P art/blender/proposals/caldera/build.py
```

[共用場景腳本](../../../art/blender/proposals/_shared/stage.py) 負責攝影機、岩面、持鎬姿勢與合成。各方向的 `build.py` 負責環境、礦物、植物與打光。定稿圖為 1600 × 900 離線算圖，使用 12 次取樣與降噪。提案按材質合併幾何，保留鎬柄握點，待選案後再拆分正式資產、設定個別原點及測試即時渲染預算。
