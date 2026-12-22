#!/bin/zsh
# UE の場所と、Unreal/ 配下のパスを決める共通設定（他のスクリプトが source する）。
# UE_ROOT（環境変数）、標準の場所の順に探し、読める候補をリンク先の実体パスへ揃える。UE_ENGINE_VERSION で版を選ぶ（既定 5.9。2026-12-22 に 5.8 から切り替えた）。
# 5.9 で保存した資産は 5.8 では開けない。5.8 へ戻すときは、切り替え前の Content の控えと Zanka.uproject の EngineAssociation も戻す。
ZK_UNREAL_DIR="${${(%):-%x}:A:h:h}"
# zsh は「&」で起動した物の優先度を自動で下げる。混んだ機械ではエディタに順番が回らず、実時間で数える待ち時間だけが過ぎて試験が落ちる（2026-12-22）。
unsetopt bg_nice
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
ZK_EDITOR_CMD="$UE_ROOT/Engine/Binaries/Mac/UnrealEditor-Cmd"
ZK_BUILD="$UE_ROOT/Engine/Build/BatchFiles/Mac/Build.sh"
# 窓の無いアプリは macOS が後回しにする（App Nap）。混んだ機械では毎秒 60 コマが 3 コマまで落ち、画面がロックされると起動の途中で止まったままになる。
# 窓を出さない起動には、必ずこの引数を付ける（2026-12-22）。
ZK_AWAKE=(-NSAppSleepDisabled YES)
export UE_ROOT ZK_UNREAL_DIR ZK_PROJECT_DIR ZK_PROJECT ZK_EVIDENCE ZK_EDITOR_APP ZK_EDITOR ZK_EDITOR_CMD ZK_BUILD

# 窓つきで起動する共通の入口。既定は open -g（前面を奪わない）。
# ZK_LAUNCH=direct は実行ファイルを直に起動する。窓が前面に出るので、画面がロック中の無人実行のときだけ使う（Tools/screen_locked.sh で確かめる）。
# なぜ要るか: 新しい版のエンジンを open 経由で初めて開くと、macOS が「外付けのボリュームへのアクセス」の許可を本人に聞き、
# 押されるまで起動が読み込みの途中で止まる（2026-12-22 に 5.9 で実測。CPU 0%・ログ無し）。直の起動は、起動した端末の許可を引き継ぐ。
# ZK_LAUNCH=offscreen は窓を作らずに描画する。本人が Mac を使っている間も、画を撮れる。速さは、ほかの作業の影響を受けるので測らない。
# 窓が無くてもエンジンは起動時にカーソルを取りに行く（描画なしのときだけ取らない）ので、引数で切る。
zk_open_app() {
  case "${ZK_LAUNCH:-open}" in
    direct) "$ZK_EDITOR" "$@" > /dev/null 2>&1 &! ;;
    offscreen) "$ZK_EDITOR" "$@" -RenderOffScreen -unattended "${ZK_AWAKE[@]}" -DefaultViewportMouseCaptureMode=NoCapture \
      "-ini:Input:[/Script/Engine.InputSettings]:bCaptureMouseOnLaunch=False" > /dev/null 2>&1 &! ;;
    *) open -g -n -a "$ZK_EDITOR_APP" --args "$@" ;;
  esac
}
