#!/bin/zsh
# 本人がキーボードとマウスを使っていない時間が N 分に達してから、後ろの命令を流す。
# 窓を開く作業（ゲームの起動・性能の測定・エディタの起動）が、本人の別作業（Chrome など）の前面を奪うのを避けるため。
# 使い方: Tools/when_idle.sh <待つ分=5> <最大で待つ分=120> <命令> [引数...]
#   例: Tools/when_idle.sh 5 120 Tools/perf_matrix.sh -r 3 base=
# 最大まで待っても条件に届かなければ、命令を流さず終了コード 7 で終わる（無理に流さない）。
# 注意: 入力が無いだけでは「画面を見ていない」とは限らない（動画を見ているなど）。5 分以上を目安にする。
set -u
need="${1:?待つ分}"; maxwait="${2:?最大で待つ分}"; shift 2
(( $# >= 1 )) || { print -u2 "流す命令がありません"; exit 2; }
idle_secs() { ioreg -c IOHIDSystem | awk '/HIDIdleTime/ {printf "%d", $NF/1000000000; exit}'; }
deadline=$(( $(date +%s) + maxwait * 60 ))
while :; do
  idle="$(idle_secs)"; idle="${idle:-0}"
  if (( idle >= need * 60 )); then
    print "入力なし ${idle} 秒（>= ${need} 分）。流します: $*"
    exec "$@"
  fi
  (( $(date +%s) >= deadline )) && { print -u2 "最大 ${maxwait} 分待っても、入力なしが ${need} 分に届きませんでした（いま ${idle} 秒）。流しません。"; exit 7; }
  sleep 20
done
