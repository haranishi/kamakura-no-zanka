#!/bin/zsh
# UE の場所と、Unreal/ 配下のパスを決める共通設定（他のスクリプトが source する）。
# UE_ROOT（環境変数）、標準の場所の順に探し、読める候補をリンク先の実体パスへ揃える。UE_ENGINE_VERSION で版を選ぶ（既定 5.9。2026-12-22 に 5.8 から切り替えた）。
# 5.9 で保存した資産は 5.8 では開けない。5.8 へ戻すときは、切り替え前の Content の控えと Zanka.uproject の EngineAssociation も戻す。
ZK_UNREAL_DIR="${${(%):-%x}:A:h:h}"
ZK_PROJECT_DIR="$ZK_UNREAL_DIR/Zanka"
ZK_PROJECT="$ZK_PROJECT_DIR/Zanka.uproject"
ZK_EVIDENCE="$ZK_UNREAL_DIR/Evidence"
ZK_VER="${UE_ENGINE_VERSION:-5.9}"
ZK_CANDIDATES=(
  "${UE_ROOT:-}"
  "/Users/Shared/Epic Games/UE_${ZK_VER}"
)
UE_ROOT=""
for c in "${ZK_CANDIDATES[@]}"; do
  [[ -n "$c" && -r "$c/Engine/Build/Build.version" ]] && { UE_ROOT="${c:A}"; break; }
done
if [[ -z "$UE_ROOT" ]]; then
  print -u2 "UE ${ZK_VER} が読めません。エンジンを外付けの置き場に入れている場合は接続を、そうでなければ UE_ROOT を確認してください。"
  return 1 2>/dev/null || exit 1
fi
# xcode-select が CommandLineTools を指していても、UE のビルドは Xcode 本体を使う。
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
ZK_EDITOR_APP="$UE_ROOT/Engine/Binaries/Mac/UnrealEditor.app"
ZK_EDITOR="$ZK_EDITOR_APP/Contents/MacOS/UnrealEditor"
ZK_BUILD="$UE_ROOT/Engine/Build/BatchFiles/Mac/Build.sh"
export UE_ROOT ZK_UNREAL_DIR ZK_PROJECT_DIR ZK_PROJECT ZK_EVIDENCE ZK_EDITOR_APP ZK_EDITOR ZK_BUILD
