#!/bin/zsh
# 人間が遊ぶ・見る用。使い方: Tools/play.sh /Game/マップ [幅x高さ]。窓つきで起動する。他のエディタが動いていると断る（ロックで直列化）。
set -u
source "${0:A:h}/ue_env.sh" || exit 1
source "${0:A:h}/_lock.sh"; zk_lock "play.sh" || exit 5
zk_assert_no_editor || exit 3
map="${1:?map}"; res="${2:-1920x1080}"
print "起動します: $map ($res)。Esc は休止画面（設定つき）。終わるには Command+Q。"
exec "$ZK_EDITOR" "$ZK_PROJECT" "$map" -game -windowed "-ResX=${res%x*}" "-ResY=${res#*x}" -ForceRes -NoSplash -DisablePython
