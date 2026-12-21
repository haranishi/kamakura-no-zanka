#!/bin/zsh
# 品質の段の候補を、同じ道・同じ測り方で順に試し、フレーム・GPU 時間を並べる。
# 使い方: Tools/perf_matrix.sh <名前=命令の列（カンマ区切り）>... 例: Tools/perf_matrix.sh base= sp67="r.ScreenPercentage 67"
# 結果は Evidence/perf_matrix_<時刻>.txt にも残す（1行=1候補）。1 候補あたり約 70 秒。
set -u
source "${0:A:h}/ue_env.sh" || exit 1
out="$ZK_EVIDENCE/perf_matrix_$(date -u +%Y%m%dT%H%M%SZ).txt"
for spec in "$@"; do
  name="${spec%%=*}"; cmds="${spec#*=}"
  ZK_EXTRA_CMDS="$cmds" "${0:A:h}/walk_test.sh" "pm_$name" down 0 36 > /dev/null 2>&1
  csv="$(ls -t "$ZK_PROJECT:h/Saved/Profiling/CSV/"*.csv 2>/dev/null | head -1)"
  sum="$(python3 -I "${0:A:h}/csv_summary.py" "$csv" 4 2>&1)"
  print -r -- "$name | $cmds | $sum" | tee -a "$out"
done
print "結果: $out"
