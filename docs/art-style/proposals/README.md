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

## 礦鎬打造

[弦月鎬](frost/forge.png) · [潮線鎬](brine/forge.png) · [退火鎬](caldera/forge.png)

三張圖依照[打造需求](../forge-brief.md)和參考影片的動作順序製作。第一人稱環境圖保留最初的外觀草案，打造圖另用可重建的鋼製鎬頭與可拆零件示範。這次只做 Blender 提案，尚未接入玩家手勢、遊戲內磨損或正式 GLB。

- **輪廓**　[共用腳本](../../../art/blender/proposals/_shared/foundry.py) 的 `DESIGNS` 以毫米記錄各案的板厚、研磨角和目標點列。每排是沿鎬頭由左到右的 `(x, 刃緣 y, 鎬背 y)`。沿刃緣往右、再沿鎬背往左即可閉合。鋼胚虛線代表目標，`actual` 是一次模擬的玩家切割紀錄。可替換為其他由左至右、同一 x 只有上下兩個交點的輪廓。研磨保留 2 mm 刃口，窄處限制斜面寬度以免穿過鎬背。
- **品質**　在各案的 `forge.blend` 選取 `04 Assembly`，到物件自訂屬性調整 `quality` 再按 F12。1 普通保留基本裝配，2 稀有加刻紋，3 超稀有加刃側光帶，4 史詩加晶核，5 傳說加金飾。第 03、04 格共用同一份研磨後的網格。圖中文字固定標示預設的傳說級。
- **拆裝**　`Grip module` 是握柄，`socket_head` 下分出鎬頭和 `Clamp module` 接合件。晶核裝在 `socket_gem`，其餘裝飾掛在 `socket_ornament_*`。拆換時保留掛點的局部座標。
- **熱度**　鋼胚、切口和亮刃材質各有一個可設關鍵影格的 `Temperature 0 - 1` 節點，經 Color Ramp 控制自發光。0 顯示冷鋼，0.32 暗紅，0.7 橘，1 亮黃。第二格切口示範 0.62，淬火後回到 0。

用 Blender 4.3 開啟各案的 `forge.blend` 按 F12 即可算圖。文字已轉成網格。若要從頭重建，請在獨立程序執行下列命令。預設從 `/usr/share/fonts/opentype/noto` 讀取 NotoSansCJK-Regular.ttc 和 NotoSansCJK-Bold.ttc，可用環境變數 `CJK_DIR` 改路徑。

```sh
blender -b --python-exit-code 1 -P art/blender/proposals/frost/forge.py
blender -b --python-exit-code 1 -P art/blender/proposals/brine/forge.py
blender -b --python-exit-code 1 -P art/blender/proposals/caldera/forge.py
```
