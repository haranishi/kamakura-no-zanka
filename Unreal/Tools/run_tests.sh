#!/bin/zsh
# 自動試験を描画なしで流す。使い方: Tools/run_tests.sh [試験名の前方一致=Zanka] [待つ最大秒=300]
# 結果は Evidence/tests/automation_<名前>.log。成功・失敗の行を抜いて出す。エディタが動いていると断る。
set -u
source "${0:A:h}/ue_env.sh" || exit 1
source "${0:A:h}/_lock.sh"; zk_lock "run_tests.sh" || exit 5
zk_assert_no_editor || exit 3
filter="${1:-Zanka}"; maxwait="${2:-300}"
log="$ZK_EVIDENCE/tests/automation_${filter//[^A-Za-z0-9_.]/_}.log"
mkdir -p "${log:h}"; : > "$log"
"$ZK_EDITOR" "$ZK_PROJECT" -nullrhi -nosplash -nosound -unattended "${ZK_AWAKE[@]}" -NoSettingsDialog -stdout -FullStdOutLogOutput \
  "-ExecCmds=Automation RunTests $filter; Quit" > "$log" 2>&1 &
pid=$!
elapsed=0
while kill -0 $pid 2>/dev/null; do
  sleep 2; elapsed=$((elapsed+2))
  if (( elapsed >= maxwait )); then print "タイムアウト（${maxwait}秒）"; break; fi
done
kill $pid 2>/dev/null; sleep 1; kill -9 $pid 2>/dev/null
print "ログ: $log  （${elapsed}秒）"
grep -E "Test Completed|Result=|Automation Test (Queue|Report)|LogAutomationController.*(Error|Warning)|Fatal|appError|TEST COMPLETE" "$log" | cut -c1-300 | head -60
