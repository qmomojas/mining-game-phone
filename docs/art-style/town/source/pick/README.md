# 弦月鎬的組裝件

在專案根目錄使用 Blender 4.3 與 Node 22 以上版本重建。

```sh
blender -b -t 1 --python-exit-code 1 -P docs/art-style/town/source/pick/build.py
```

`measure.mjs` 取出遊戲啟動時用來量握點的握柄、套環、插槽與飾件。Blender 以相同尺寸加上髹金菱紋、纏繩、扣爪、鉚飾和墜片。兩份 `.blend` 都將零件掛在組裝位置，輸出則各自保留掛點局部座標。每單位為一公尺。Blender 的 Z 軸朝上，匯出 glTF 後握柄沿 Y 軸直立。

| 每種畫風各一組 GLB | 掛點 | 用途 |
| --- | --- | --- |
| `ash` | 握把原點 | 木柄，提供 `socket_head` |
| `binding` | `socket_head` | 套環，提供 `socket_gem` 和第 2、3、5 級加飾掛點 |
| `bezel` | `socket_gem` | 晶核座，提供第 4 級加飾掛點 |
| `ornaments` | `socket_ornament_2` 到 `socket_ornament_5` | +1 金屬刻飾、+2 嵌線和箍環、+3 晶核、+4 繫帶墜片 |

遊戲第一次收到 +1 以上的品質時才載入該畫風的加飾組。遊戲端展開焊接過的頂點，重算法線以保留平面刻面。頂點色採用與場景相同的顯示空間，純白標記要跟著礦種換色的琺瑯和寶石。材質與品質獨立更新，裝備變動不影響握點。

鎬頭由 `Grotto.blade(sections, thickness, angle)` 即時生成。每個截面依序記錄 X、刃口高度、背脊高度，和厚度一樣使用毫米，角度使用度。鑲線、刃面與材質紋路都跟著截面走。刀尖位於局部 −X，既有的 VR 旋轉節點將它轉到 −Z。`temperature(t)` 在 0、⅓、⅔、1 之間將常溫材質漸變到暗紅、橘色、亮黃，退熱後還原礦種材質。
