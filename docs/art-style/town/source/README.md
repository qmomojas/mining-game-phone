# 村落美術原始檔

在專案根目錄使用 Blender 4.3 和 Node 22 以上版本。每支腳本會重建同目錄的 `.blend`，並將遊戲使用的 GLB 寫到 `web/assets/town/`。各物件的局部座標以公尺為單位，匯出時轉為 glTF 的 Y 軸朝上。

```sh
blender -b -t 1 --python-exit-code 1 -P docs/art-style/town/source/stations/build.py
blender -b -t 1 --python-exit-code 1 -P docs/art-style/town/source/miner/build.py
blender -b -t 1 --python-exit-code 1 -P docs/art-style/town/source/pick/build.py
```

- 站點的 `sell.glb` 和 `forge.glb` 以 −Z 為建模正面。載入後由 `Grotto.station()` 連同招牌和火光轉為局部 +Z，原點在地面。
- 礦工的 `miner.glb` 使用兩個網格。`worker` 的原點在雙腳間，`swing` 的原點在右肩。頂點屬性 `_TINT` 的值 0 保留原色，1 套用布色，2 套用鎬頭材質色。
- [礦鎬模組](pick/README.md)使用遊戲中的握點尺寸。兩種畫風的柄、箍、晶核座和加飾分別輸出到 `web/assets/town/pick/`。

## 重建 glTF 載入器

`web/assets/town/GLTFLoader.min.js` 來自 [three@0.128.0](https://www.npmjs.com/package/three/v/0.128.0) 的 `examples/js/loaders/GLTFLoader.js`。這是搭配遊戲 Three.js r128 全域變數的版本。以 Terser 5.39.0 壓縮，檔案開頭保留套件的 MIT 授權全文。重新打包這支載入器時，在專案根目錄執行下面的命令。重建 Blender 模型不需要執行這一步。

```sh
set -eu
dir=$(mktemp -d)
npm pack --silent --pack-destination "$dir" three@0.128.0
tar -xzf "$dir/three-0.128.0.tgz" -C "$dir" --strip-components=1
{
  printf '/*! three@0.128.0 examples/js/loaders/GLTFLoader.js\n'
  cat "$dir/LICENSE"
  printf '\n*/\n'
  npm exec --yes --package=terser@5.39.0 -- terser "$dir/examples/js/loaders/GLTFLoader.js" --compress --mangle
} > "$dir/GLTFLoader.min.js"
cp "$dir/GLTFLoader.min.js" web/assets/town/GLTFLoader.min.js
```
