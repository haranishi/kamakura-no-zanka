#!/bin/zsh
# 歩きの試験: 序幕を窓つきで起動し、自動歩行（WalkBot）で道を歩かせながら性能を測る。
# 使い方: Tools/walk_test.sh <ラベル> [down|back] [0=歩き|1=走り] [測る秒=75] [解像度=1920x1080]
# 結果: Saved/Evidence/perf_<ラベル>_<時刻>.json と、ログの ZANKA_PERF_RESULT / ZANKA_WALKBOT_DONE の行。
# 他のエディタが動いていると断る。終わったら（秒数 + 余裕で）自分で閉じる。人間が遊ぶときは play.sh を使う。
set -u
source "${0:A:h}/ue_env.sh" || exit 1
source "${0:A:h}/_lock.sh"; zk_lock "walk_test.sh" || exit 5
zk_assert_no_editor || exit 3
label="${1:?ラベル}"; dir="${2:-down}"; run="${3:-0}"; secs="${4:-75}"; res="${5:-1920x1080}"
route="$ZK_UNREAL_DIR/Generated/kamakura-escape/route_${dir}_cm.json"
[[ -f "$route" ]] || { print -u2 "道のデータが無い: $route"; exit 2; }
log="$ZK_EVIDENCE/tests/walk_${label}.log"; mkdir -p "${log:h}"; : > "$log"
id="walk_${label}_$$"
# 画面の前面を奪わないよう open -g で起動し、ログは -ABSLOG で受ける。止めるのは、この id の付いた自分のプロセスだけ。
prof="zanka.at 6 csvprofile start,zanka.at $((secs-4)) csvprofile stop,zanka.at 16 ProfileGPU"
# ZK_NOPROF=1: 測定のための記録（CSV と GPU の内訳）を切る。記録そのものがフレーム時間に足す分（VSM の統計など）を確かめるため。
[[ "${ZK_NOPROF:-0}" == "1" ]] && prof="zanka.at 1 stat none"
shots="zanka.shot.at 8 ${label}_a,zanka.shot.at 20 ${label}_b,zanka.shot.at 32 ${label}_c,zanka.shot.at 44 ${label}_d"
open -g -n -a "$ZK_EDITOR_APP" --args "$ZK_PROJECT" /Game/Zanka/Maps/Kamakura_Escape -game -windowed "-ResX=${res%x*}" "-ResY=${res#*x}" -ForceRes \
  -NoSplash -nosound -DisablePython "-WalkTestId=$id" "-ABSLOG=$log" \
  "-ExecCmds=zanka.hud 1,zanka.anim.debug 1,${ZK_EXTRA_CMDS:+$ZK_EXTRA_CMDS,}zanka.perf.start $secs $label,zanka.walkbot.start $route $run,$prof,$shots"
sleep 3
pid="$(pgrep -f "UnrealEditor.*-WalkTestId=$id" | head -1)"
[[ -n "$pid" ]] || { print -u2 "起動したプロセスが見つからない"; exit 4; }
elapsed=0
while kill -0 $pid 2>/dev/null; do
  if grep -q "ZANKA_PERF_RESULT" "$log"; then sleep 3; break; fi
  sleep 2; elapsed=$((elapsed+2))
  if (( elapsed >= secs + 240 )); then print "タイムアウト（${elapsed}秒）"; break; fi
done
kill $pid 2>/dev/null; sleep 1; kill -9 $pid 2>/dev/null
print "ログ: $log  （${elapsed}秒）"
grep -E "ZANKA_PERF_RESULT|ZANKA_WALKBOT_DONE|ZANKA_SHOT|LogZanka|Fatal|appError" "$log" | cut -c1-500 | head -40
