#!/bin/sh
# From the repo root, rebuild the same-origin scripts used by web/index.html.
set -eu
dir=$(mktemp -d)
mkdir "$dir/three" "$dir/qr"
npm pack --silent --pack-destination "$dir" three@0.128.0 qrcode-generator@1.4.4
tar -xzf "$dir/three-0.128.0.tgz" -C "$dir/three" --strip-components=1
tar -xzf "$dir/qrcode-generator-1.4.4.tgz" -C "$dir/qr" --strip-components=1
mkdir -p web/vendor
cp "$dir/three/build/three.min.js" web/vendor/three-r128.min.js
lib="$dir/three/examples/js"
npm exec --yes --package=terser@5.39.0 -- terser \
  "$lib/objects/MarchingCubes.js" "$lib/shaders/CopyShader.js" \
  "$lib/shaders/LuminosityHighPassShader.js" "$lib/postprocessing/EffectComposer.js" \
  "$lib/postprocessing/RenderPass.js" "$lib/postprocessing/ShaderPass.js" \
  "$lib/postprocessing/UnrealBloomPass.js" "$lib/loaders/GLTFLoader.js" \
  "$lib/shaders/GammaCorrectionShader.js" "$dir/qr/qrcode.js" \
  -o web/vendor/screen-addons.min.js
sed '/three.js authors/a Copyright (c) 2009 Kazuhiko Arase (qrcode-generator 1.4.4)' "$dir/three/LICENSE" >web/vendor/LICENSE.txt
