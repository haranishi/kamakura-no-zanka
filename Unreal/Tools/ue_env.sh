#!/bin/zsh
# UE の場所と、Unreal/ 配下のパスを決める共通設定（他のスクリプトが source する）。
# UE_ROOT（環境変数）、標準の場所の順に探し、読める候補をリンク先の実体パスへ揃える。UE_ENGINE_VERSION で 5.8 / 5.9 を選ぶ（既定 5.8）。
ZK_UNREAL_DIR="${${(%):-%x}:A:h:h}"
ZK_PROJECT_DIR="$ZK_UNREAL_DIR/Zanka"
ZK_PROJECT="$ZK_PROJECT_DIR/Zanka.uproject"
ZK_EVIDENCE="$ZK_UNREAL_DIR/Evidence"
ZK_VER="${UE_ENGINE_VERSION:-5.8}"
ZK_CANDIDATES=(
  "${UE_ROOT:-}"
  "/Users/Shared/Epic Games/UE_${ZK_VER}"
  "/Volumes/Projects-4TB/Applications/Development/UE_${ZK_VER}"
)
UE_ROOT=""
for c in "${ZK_CANDIDATES[@]}"; do
  [[ -n "$c" && -r "$c/Engine/Build/Build.version" ]] && { UE_ROOT="${c:A}"; break; }
done
if [[ -z "$UE_ROOT" ]]; then
  print -u2 "UE ${ZK_VER} が読めません。外付け SSD（Projects-4TB）が接続されているか、UE_ROOT を確認してください。"
  return 1 2>/dev/null || exit 1
fi
# xcode-select が CommandLineTools を指していても、UE のビルドは Xcode 本体を使う（Xcode は外付け SSD 上の近道）。
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
ZK_EDITOR_APP="$UE_ROOT/Engine/Binaries/Mac/UnrealEditor.app"
ZK_EDITOR="$ZK_EDITOR_APP/Contents/MacOS/UnrealEditor"
ZK_BUILD="$UE_ROOT/Engine/Build/BatchFiles/Mac/Build.sh"
export UE_ROOT ZK_UNREAL_DIR ZK_PROJECT_DIR ZK_PROJECT ZK_EVIDENCE ZK_EDITOR_APP ZK_EDITOR ZK_BUILD
