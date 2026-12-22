#!/bin/zsh
# 空の地図で序幕の会話・保存を起動せず、試験台だけを使う。
set -u
label="${1:-}"
if (( $# != 1 || ${#label} > 64 )) || [[ -z "$label" || "$label" == *[^[:alnum:]_.-]* ]]; then
  print -u2 "使い方  Tools/motion_test.sh <ラベル>（英数字・日本語・_・-・. で64文字以内）"
  exit 2
fi
source "${0:A:h}/ue_env.sh" || exit 1
source "${0:A:h}/_lock.sh" || exit 1
zk_lock "motion_test.sh" || exit 5
zk_assert_no_editor || exit 3

log="$ZK_EVIDENCE/tests/motion_${label}.log"
report="$ZK_PROJECT_DIR/Saved/Evidence/motion_${label}.json"
mkdir -p "${log:h}" || exit 1
: > "$log" || exit 1
pid=""
zk_motion_cleanup() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null
    sleep 2
    if kill -0 "$pid" 2>/dev/null; then kill -9 "$pid" 2>/dev/null; fi
    wait "$pid" 2>/dev/null
  fi
  zk_unlock
}
trap zk_motion_cleanup EXIT
trap 'exit 130' INT TERM HUP

"$ZK_EDITOR" "$ZK_PROJECT" "/Engine/Maps/Entry?game=/Script/Zanka.ZankaGameMode" \
  -game -nullrhi -nosplash -nosound -unattended "${ZK_AWAKE[@]}" -NoSettingsDialog -DisablePython -benchmark -fps=60 \
  "-ABSLOG=$log" "-ExecCmds=zanka.motion.measure $label,zanka.at 30 quit" &
pid=$!
elapsed=0
while kill -0 "$pid" 2>/dev/null; do
  if (( elapsed >= 300 )); then
    print -u2 "測定が300秒以内に終わりませんでした。ログは $log にあります。"
    exit 4
  fi
  sleep 1
  (( elapsed += 1 ))
done
wait "$pid"
code=$?
pid=""
print "ログ  $log"
grep -E 'ZANKA_MOTION_(METRIC|RESULT)|Fatal|appError|LogZanka: (Error|Warning)' "$log"
(( code == 0 )) || exit "$code"
[[ -s "$report" ]] && grep -q 'ZANKA_MOTION_RESULT .*saved=1' "$log" || exit 1
print "測定結果  $report"
grep -q 'ZANKA_MOTION_RESULT pass ' "$log" || exit 1
