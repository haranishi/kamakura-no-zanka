#!/bin/sh
set -eu

if [ -z "${KZ_WORLDS_DIR:-}" ] || [ ! -d "$KZ_WORLDS_DIR" ]; then
  echo 'KZ_WORLDS_DIR に地図別フォルダの親ディレクトリを設定してください。' >&2
  exit 1
fi
if [ "$#" -eq 0 ]; then
  set -- suwa toge onakage kotesashi fuchu idesawa kamakura-return
fi
unreal=$(CDPATH= cd "$(dirname "$0")/.." && pwd)
for map do
  node "$unreal/Studio/export-ue.mjs" --worlds "$KZ_WORLDS_DIR" --map "$map" \
    --out "$unreal/Generated/$map" --size 1009
done
