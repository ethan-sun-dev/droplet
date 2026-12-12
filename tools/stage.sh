#!/bin/bash
# check 和 snapshot 只认工程里的 index.html；英文版和片尾是 compositions/ 里另外的入口文件（渲染时用 render -c 选）。
# 所以要查它们时，先把工程复制到一个临时目录、把要查的那个文件放成 index.html，再在那个目录里跑 check / snapshot。
# 用法（在仓库根目录下）： bash tools/stage.sh compositions/en.html <临时目录>，然后 cd 到那个目录跑 check / snapshot
set -euo pipefail
entry="$1"; dest="$2"
mkdir -p "$dest/assets"
cp "$entry" "$dest/index.html"
cp film.js ship.js lookdev.js hyperframes.json meta.json package.json "$dest/"
cp -R assets/vendor "$dest/assets/"
cp assets/*.wav "$dest/assets/"
echo "$dest"
